import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { executedTrades, tradeTickets, positionsSnapshot, auditLog } from "@/lib/db/schema";
import { eq, inArray } from "drizzle-orm";
import { alpaca } from "@/lib/alpaca";
import { annotatePositions, evaluateHardStop, closePosition, recentlyExited } from "@/lib/exits";
import { getSettings } from "@/lib/settings";
import { attachProtectiveOrders, cancelProtectiveOrders } from "@/lib/protective";
import { writeEntryThesis } from "@/lib/journal";

export const dynamic = "force-dynamic";

const OPEN_STATES = ["new", "accepted", "pending_new", "partially_filled", "accepted_for_bidding", "submitted"];
const STALE_ORDER_MS = 15 * 60 * 1000; // 15 min — last-resort market sell for exits
const EXIT_CHASE_MS = 5 * 60 * 1000;   // 5 min — chase unfilled exit limits

export async function POST() {
  // 1. Reconcile any executed_trades that aren't terminal
  const openTrades = await db.select().from(executedTrades).where(inArray(executedTrades.status, OPEN_STATES));
  let reconciled = 0;
  let cancelled = 0;
  for (const t of openTrades) {
    try {
      const age = Date.now() - new Date(t.submittedAt).getTime();
      const order = await alpaca.order(t.alpacaOrderId);

      // Detect if this is an EXIT order (side opposite to ticket action)
      const [relatedTt] = await db.select({ action: tradeTickets.action }).from(tradeTickets).where(eq(tradeTickets.id, t.ticketId)).limit(1);
      const isExit = relatedTt && (
        (relatedTt.action === "BUY" && t.side === "sell") ||
        (relatedTt.action === "SELL" && t.side === "buy")
      );

      // Chase unfilled exit limits every 5 min — lower price by 0.2% each chase.
      // Never market sell. Keep chasing until filled.
      if (isExit && age > EXIT_CHASE_MS && OPEN_STATES.includes(order.status) && order.type === "limit") {
        try { await alpaca.cancelOrder(t.alpacaOrderId); } catch { /* ok */ }
        const oldLimit = Number(order.limit_price ?? 0);
        const chaseLimit = t.side === "sell" ? oldLimit * 0.998 : oldLimit * 1.002;
        try {
          const newOrder = await alpaca.submitLimit({ symbol: t.symbol, side: t.side as "buy" | "sell", qty: order.qty ?? "0", limitPrice: chaseLimit });
          await db.update(executedTrades).set({ alpacaOrderId: newOrder.id, status: newOrder.status, submittedAt: new Date() }).where(eq(executedTrades.id, t.id));
          await db.insert(auditLog).values({ actor: "system", action: "exit_chase_repriced", payload: { symbol: t.symbol, old_limit: oldLimit, new_limit: chaseLimit, age_ms: age, chase_num: Math.floor(age / EXIT_CHASE_MS) } });
        } catch (e) {
          await db.insert(auditLog).values({ actor: "system", action: "exit_chase_error", payload: { symbol: t.symbol, error: (e as Error).message } });
        }
        cancelled++;
        continue;
      }

      // Cancel stale ENTRY orders after 15 min
      if (!isExit && age > STALE_ORDER_MS && OPEN_STATES.includes(order.status)) {
        try { await alpaca.cancelOrder(t.alpacaOrderId); } catch { /* may already be terminal */ }
        await db.update(executedTrades).set({ status: "canceled" }).where(eq(executedTrades.id, t.id));
        await db.update(tradeTickets).set({ status: "rejected", blockReason: "stale_order_cancelled_15min" }).where(eq(tradeTickets.id, t.ticketId));
        await db.insert(auditLog).values({
          actor: "system",
          action: "stale_order_cancelled",
          payload: { order_id: t.alpacaOrderId, symbol: t.symbol, age_ms: age, ticket_id: t.ticketId },
        });
        cancelled++;
        continue;
      }

      const wasFilled = order.status === "filled";
      const wasRejected = ["canceled", "expired", "rejected", "done_for_day"].includes(order.status);
      await db
        .update(executedTrades)
        .set({
          status: order.status,
          filledQty: order.filled_qty,
          filledAvgPrice: order.filled_avg_price ?? null,
          filledAt: order.filled_at ? new Date(order.filled_at) : null,
        })
        .where(eq(executedTrades.id, t.id));
      if (wasFilled) {
        await db.update(tradeTickets).set({ status: "filled" }).where(eq(tradeTickets.id, t.ticketId));
        reconciled++;
        // Journal: write entry thesis for this trade
        if (!isExit) {
          void writeEntryThesis(t.ticketId).catch((e) =>
            console.warn("[reconcile] journal thesis failed:", (e as Error).message));
        }

        // Attach protective orders ONLY for entry fills, never exits.
        try {
          const [tt] = await db.select().from(tradeTickets).where(eq(tradeTickets.id, t.ticketId)).limit(1);
          if (tt && !isExit && (tt.action === "BUY" || tt.action === "SELL") && !tt.alpacaStopOrderId && !tt.alpacaTpOrderId) {
            await attachProtectiveOrders({
              ticketId: tt.id,
              symbol: tt.symbol,
              side: tt.action === "BUY" ? "buy" : "sell",
              filledQty: order.filled_qty,
              filledAvgPrice: Number(order.filled_avg_price ?? 0),
              stopLoss: tt.stopLoss != null ? Number(tt.stopLoss) : null,
              takeProfit: tt.takeProfit != null ? Number(tt.takeProfit) : null,
            });
          }
        } catch (e) {
          console.warn(`[reconcile] attachProtectiveStop ${t.ticketId} failed:`, (e as Error).message);
        }
      } else if (wasRejected) {
        await db.update(tradeTickets).set({ status: "rejected", blockReason: order.status }).where(eq(tradeTickets.id, t.ticketId));
        reconciled++;
      }
    } catch (e) {
      console.warn(`[reconcile] ${t.alpacaOrderId}:`, (e as Error).message);
    }
  }

  // 2. Snapshot positions + account equity
  let positionsList = [] as Awaited<ReturnType<typeof alpaca.positions>>;
  try {
    const [positions, acct] = await Promise.all([alpaca.positions(), alpaca.account()]);
    positionsList = positions;
    const at = new Date();
    if (positions.length === 0) {
      await db.insert(positionsSnapshot).values({
        snapshotAt: at,
        symbol: "_CASH",
        qty: "0",
        avgPrice: null,
        marketValue: null,
        unrealizedPl: null,
        equity: acct.equity,
        cash: acct.cash,
      });
    } else {
      for (const p of positions) {
        await db.insert(positionsSnapshot).values({
          snapshotAt: at,
          symbol: p.symbol,
          qty: p.qty,
          avgPrice: p.avg_entry_price,
          marketValue: p.market_value,
          unrealizedPl: p.unrealized_pl,
          equity: acct.equity,
          cash: acct.cash,
        });
      }
    }
  } catch (e) {
    console.warn("[reconcile] snapshot failed:", (e as Error).message);
  }

  // 3. Hard stop / take-profit enforcement (in-process — required for crypto since
  //    Alpaca crypto doesn't support bracket / OCO orders).
  let stopsHit = 0;
  if (positionsList.length) {
    try {
      const s = await getSettings();
      const annotated = await annotatePositions(positionsList);
      for (const info of annotated) {
        const decision = evaluateHardStop(info);
        if (!decision.shouldExit) continue;
        // Kill switch blocks NEW entries, never exits. Blocking a stop-loss
        // exit is the opposite of safety (Codex finding #2).
        if (await recentlyExited(info.symbol, 60_000)) continue; // de-dupe within 60s
        try {
          await closePosition(info, decision.reason!, decision.detail ?? "");
          stopsHit++;
        } catch (e) {
          console.warn(`[reconcile] hard-stop close ${info.symbol} failed:`, (e as Error).message);
        }
      }
    } catch (e) {
      console.warn("[reconcile] hard-stop pass failed:", (e as Error).message);
    }
  }

  await db.insert(auditLog).values({ actor: "cron", action: "reconcile", payload: { open: openTrades.length, reconciled, cancelled, stopsHit } });
  return NextResponse.json({ ok: true, open: openTrades.length, reconciled, cancelled, stopsHit });
}
