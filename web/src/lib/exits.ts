import "server-only";
import { db } from "./db/client";
import { executedTrades, tradeTickets, auditLog } from "./db/schema";
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { alpaca, type AlpacaPosition } from "./alpaca";
import { isCrypto } from "./symbols";
import { cancelProtectiveOrders } from "./protective";
import { writeExitAutopsy } from "./journal";

export type ExitInfo = {
  symbol: string;
  qty: number;          // signed; positive=long
  avgEntry: number;
  currentPrice: number;
  unrealizedPl: number;
  stopLoss: number | null;
  takeProfit: number | null;
  ticketId: number | null;
  alpacaStopOrderId: string | null;
  alpacaTpOrderId: string | null;
  stopOrderKind: string | null;  // "trailing_stop" | "stop_limit" | "cron" | null
};

// Look up the most recent BUY ticket for each open position to pull its stop/target.
export async function annotatePositions(positions: AlpacaPosition[]): Promise<ExitInfo[]> {
  const out: ExitInfo[] = [];
  for (const p of positions) {
    const qty = Number(p.qty);
    const side = qty >= 0 ? "buy" : "sell";

    // Most recent executed trade on this symbol that matches side
    // Alpaca positions return "ADAUSD" but DB may store "ADA/USD".
    // Normalize both sides by stripping / and - for comparison.
    const normSymbol = p.symbol.replace(/[/-]/g, "").toUpperCase();
    const recent = await db
      .select({
        ticketId: executedTrades.ticketId,
        stopLoss: tradeTickets.stopLoss,
        takeProfit: tradeTickets.takeProfit,
        alpacaStopOrderId: tradeTickets.alpacaStopOrderId,
        alpacaTpOrderId: tradeTickets.alpacaTpOrderId,
        stopOrderKind: tradeTickets.stopOrderKind,
      })
      .from(executedTrades)
      .innerJoin(tradeTickets, eq(tradeTickets.id, executedTrades.ticketId))
      .where(
        and(
          sql`REPLACE(REPLACE(${executedTrades.symbol}, '/', ''), '-', '') = ${normSymbol}`,
          eq(executedTrades.side, side as "buy" | "sell"),
          eq(executedTrades.status, "filled"),
        ),
      )
      .orderBy(desc(executedTrades.submittedAt))
      .limit(1);

    out.push({
      symbol: p.symbol,
      qty,
      avgEntry: Number(p.avg_entry_price),
      currentPrice: Number(p.current_price),
      unrealizedPl: Number(p.unrealized_pl),
      stopLoss: recent[0]?.stopLoss != null ? Number(recent[0].stopLoss) : null,
      takeProfit: recent[0]?.takeProfit != null ? Number(recent[0].takeProfit) : null,
      ticketId: recent[0]?.ticketId ?? null,
      alpacaStopOrderId: recent[0]?.alpacaStopOrderId ?? null,
      alpacaTpOrderId: recent[0]?.alpacaTpOrderId ?? null,
      stopOrderKind: recent[0]?.stopOrderKind ?? null,
    });
  }
  return out;
}

export type ExitReason =
  | "stop_loss"
  | "take_profit"
  | "llm_close"
  | "kill_switch"
  | "max_hold_time"
  | "manual";

export type ExitDecision = {
  shouldExit: boolean;
  reason?: ExitReason;
  detail?: string;
};

// Pure: given a position + stop/target, decide if we should exit based on price.
export function evaluateHardStop(info: ExitInfo): ExitDecision {
  if (info.qty === 0) return { shouldExit: false };
  const isLong = info.qty > 0;
  if (isLong) {
    if (info.stopLoss != null && info.currentPrice <= info.stopLoss) {
      return { shouldExit: true, reason: "stop_loss", detail: `${info.currentPrice} <= stop ${info.stopLoss}` };
    }
    if (info.takeProfit != null && info.currentPrice >= info.takeProfit) {
      return { shouldExit: true, reason: "take_profit", detail: `${info.currentPrice} >= target ${info.takeProfit}` };
    }
  } else {
    if (info.stopLoss != null && info.currentPrice >= info.stopLoss) {
      return { shouldExit: true, reason: "stop_loss", detail: `${info.currentPrice} >= stop ${info.stopLoss}` };
    }
    if (info.takeProfit != null && info.currentPrice <= info.takeProfit) {
      return { shouldExit: true, reason: "take_profit", detail: `${info.currentPrice} <= target ${info.takeProfit}` };
    }
  }
  return { shouldExit: false };
}

// Close a position by submitting a market order that flips its side.
// Notional sizing = abs(qty) * currentPrice. Logs to audit_log + executed_trades.
export async function closePosition(info: ExitInfo, reason: ExitReason, detail: string) {
  if (info.qty === 0) return;
  const closeSide: "buy" | "sell" = info.qty > 0 ? "sell" : "buy";
  const notional = Math.max(1, Math.abs(info.qty) * info.currentPrice);

  // Check if there's already an open exit order for this symbol — don't stack duplicates
  const symbolNorm = info.symbol.replace(/[/-]/g, "").toUpperCase();
  try {
    const openOrders = await alpaca.orders({ status: "open" });
    const existingExit = openOrders.find((o) => {
      const oNorm = o.symbol.replace(/[/-]/g, "").toUpperCase();
      return oNorm === symbolNorm && o.side === closeSide;
    });
    if (existingExit) return; // exit already in flight, let it fill or get chased
  } catch { /* if we can't check, proceed cautiously */ }

  // Cancel protective orders (TP/SL) that might lock qty
  if (info.ticketId) {
    try { await cancelProtectiveOrders(info.ticketId); } catch { /* best-effort */ }
  }

  // Brief settle for Alpaca to free cancelled order balances
  await new Promise<void>((r) => setTimeout(r, 1500));

  try {
    // ALL exits use limit orders — never market. Limit with chase is always better.
    // For stops: tighter limit (0.3% buffer). For TP: 0.1% buffer.
    const buffer = reason === "stop_loss" ? 0.003 : 0.001;
    const limitPrice = closeSide === "sell"
      ? info.currentPrice * (1 - buffer)
      : info.currentPrice * (1 + buffer);
    const order = await alpaca.submitLimit({
      symbol: info.symbol,
      side: closeSide,
      qty: String(Math.abs(info.qty)),
      limitPrice,
    });
    await db.insert(executedTrades).values({
      ticketId: info.ticketId ?? 0,
      alpacaOrderId: order.id,
      side: closeSide,
      symbol: order.symbol,
      notional: notional.toFixed(2),
      filledQty: order.filled_qty,
      filledAvgPrice: order.filled_avg_price ?? null,
      status: order.status,
    });
    await db.insert(auditLog).values({
      actor: "alpaca",
      action: "exit_submitted",
      payload: { symbol: info.symbol, reason, detail, notional, order_id: order.id, crypto: isCrypto(info.symbol) },
    });
    // Journal: write exit autopsy (async, don't block the exit)
    if (info.ticketId) {
      void writeExitAutopsy(info.ticketId, reason, detail).catch((e) =>
        console.warn("[exit] journal autopsy failed:", (e as Error).message));
    }
    return order;
  } catch (e) {
    await db.insert(auditLog).values({
      actor: "alpaca",
      action: "exit_error",
      payload: { symbol: info.symbol, reason, detail, error: (e as Error).message },
    });
    throw e;
  }
}

// Panic-close VULNERABLE positions only. A position is "vulnerable" if it has
// NO stop_loss recorded in the DB — meaning we have no exit plan for it. Positions
// with a stored stop_loss are left alone on shutdown; the user trusts that stop
// (enforced by the hard-stops cron while running, or by a future Alpaca-native stop).
//
// Called by:
//   - The /api/positions/close-all endpoint (manual or external)
//   - The shutdown hook on graceful exit
//   - The uncaughtException hook on crash
// Bypasses the kill switch by design — this IS the safety net.
//
// `force=true` (e.g. for manual /close-all) closes EVERYTHING regardless of stops.
export async function closeAllPositions(reason: string, opts: { force?: boolean } = {}): Promise<{
  attempted: number;
  closed: number;
  skipped: number;
  errors: { symbol: string; error: string }[];
}> {
  const errors: { symbol: string; error: string }[] = [];
  let attempted = 0;
  let closed = 0;
  let skipped = 0;
  try {
    const positions = await alpaca.positions();
    attempted = positions.length;
    if (positions.length === 0) return { attempted: 0, closed: 0, skipped: 0, errors: [] };

    const annotated = await annotatePositions(positions);
    // "Vulnerable" = nothing covering it: no Alpaca-native protective order AND no DB stop_loss.
    // Anything with either kind of stop survives a non-force shutdown.
    const isProtected = (p: ExitInfo) => p.alpacaStopOrderId != null || p.stopLoss != null;
    const targets = opts.force ? annotated : annotated.filter((p) => !isProtected(p));
    skipped = annotated.length - targets.length;

    await db.insert(auditLog).values({
      actor: "system",
      action: "panic_close_initiated",
      payload: {
        reason,
        count: positions.length,
        force: !!opts.force,
        will_close: targets.map((t) => t.symbol),
        will_skip: annotated.filter(isProtected).map((p) => ({ symbol: p.symbol, kind: p.stopOrderKind ?? "db_only" })),
      },
    });

    for (const info of targets) {
      try {
        await closePosition(info, "manual", `panic_close: ${reason}`.slice(0, 200));
        closed++;
      } catch (e) {
        errors.push({ symbol: info.symbol, error: (e as Error).message });
      }
    }
  } catch (e) {
    errors.push({ symbol: "_lookup", error: (e as Error).message });
  }
  return { attempted, closed, skipped, errors };
}

// Was this position closed via a hard stop in the last N seconds? Used to avoid
// double-firing the same exit on consecutive reconcile cycles.
export async function recentlyExited(symbol: string, sinceMs = 60_000): Promise<boolean> {
  const since = new Date(Date.now() - sinceMs);
  const normSymbol = symbol.replace(/[/-]/g, "").toUpperCase();
  const rows = await db
    .select({ payload: auditLog.payload })
    .from(auditLog)
    .where(and(eq(auditLog.action, "exit_submitted"), gte(auditLog.ts, since)))
    .limit(20);
  if (!rows.length) return false;
  return rows.some((r) => {
    // MariaDB stores json as LONGTEXT — mysql2 may return string or object
    const p = typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload;
    const pSym = (p?.symbol ?? "").replace(/[/-]/g, "").toUpperCase();
    return pSym === normSymbol;
  });
}
