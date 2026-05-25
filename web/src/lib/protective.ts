import "server-only";
import { alpaca } from "./alpaca";
import { isCrypto } from "./symbols";
import { db } from "./db/client";
import { tradeTickets, auditLog } from "./db/schema";
import { eq } from "drizzle-orm";

// After an entry order fills, attach Alpaca-native protective orders:
//   1. STOP side   — trailing_stop (equity) or stop_limit (crypto, best-effort)
//   2. PROFIT side — limit sell/buy at take_profit price (works for both asset classes)
//
// When either side fills, cancelProtectiveOrders() must be called to cancel the
// other (OCO pattern). The reconcile-orders cron + closePosition handle this.

export type ProtectiveResult = {
  stop: { kind: string; orderId: string | null };
  tp: { kind: string; orderId: string | null };
};

export async function attachProtectiveOrders(args: {
  ticketId: number;
  symbol: string;
  side: "buy" | "sell";
  filledQty: string;
  filledAvgPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
}): Promise<ProtectiveResult> {
  const exitSide: "buy" | "sell" = args.side === "buy" ? "sell" : "buy";
  const crypto = isCrypto(args.symbol);
  const result: ProtectiveResult = {
    stop: { kind: "none", orderId: null },
    tp: { kind: "none", orderId: null },
  };

  // --- STOP SIDE ---
  if (args.stopLoss != null) {
    if (!crypto) {
      const distance = Math.abs(args.filledAvgPrice - args.stopLoss);
      const trailPercent = (distance / args.filledAvgPrice) * 100;
      if (Number.isFinite(trailPercent) && trailPercent > 0 && trailPercent <= 50) {
        try {
          const order = await alpaca.submitTrailingStop({
            symbol: args.symbol, side: exitSide, qty: args.filledQty, trailPercent,
          });
          result.stop = { kind: "trailing_stop", orderId: order.id };
        } catch (e) {
          result.stop = { kind: "cron", orderId: null };
        }
      } else {
        result.stop = { kind: "cron", orderId: null };
      }
    } else {
      // Crypto: do NOT submit stop_limit to Alpaca. They go stale when price
      // gaps past the limit (common on volatile crypto), locking buying power.
      // Instead, the hard-stops cron checks every 15s and fires an instant
      // market sell via closePosition — guaranteed fill, no stale orders.
      result.stop = { kind: "cron", orderId: null };
    }
  }

  // --- TAKE-PROFIT SIDE ---
  if (args.takeProfit != null) {
    try {
      const order = await alpaca.submitLimit({
        symbol: args.symbol, side: exitSide, qty: args.filledQty,
        limitPrice: args.takeProfit,
      });
      result.tp = { kind: "limit", orderId: order.id };
    } catch {
      result.tp = { kind: "cron", orderId: null };
    }
  }

  // Persist to ticket
  await db.update(tradeTickets).set({
    alpacaStopOrderId: result.stop.orderId,
    alpacaTpOrderId: result.tp.orderId,
    stopOrderKind: result.stop.kind,
  }).where(eq(tradeTickets.id, args.ticketId));

  await db.insert(auditLog).values({
    actor: "system",
    action: "protective_orders_attached",
    payload: { ticket_id: args.ticketId, symbol: args.symbol, ...result },
  });

  return result;
}

// Cancel both protective orders on a ticket (OCO: one filled → cancel the other,
// or position closed externally → cancel both).
export async function cancelProtectiveOrders(ticketId: number) {
  const [tt] = await db.select({
    alpacaStopOrderId: tradeTickets.alpacaStopOrderId,
    alpacaTpOrderId: tradeTickets.alpacaTpOrderId,
  }).from(tradeTickets).where(eq(tradeTickets.id, ticketId)).limit(1);
  if (!tt) return;

  const cancelled: string[] = [];
  if (tt.alpacaStopOrderId) {
    try { await alpaca.cancelOrder(tt.alpacaStopOrderId); cancelled.push("stop"); } catch { /* already terminal */ }
  }
  if (tt.alpacaTpOrderId) {
    try { await alpaca.cancelOrder(tt.alpacaTpOrderId); cancelled.push("tp"); } catch { /* already terminal */ }
  }

  if (cancelled.length) {
    await db.update(tradeTickets).set({
      alpacaStopOrderId: null,
      alpacaTpOrderId: null,
    }).where(eq(tradeTickets.id, ticketId));

    await db.insert(auditLog).values({
      actor: "system",
      action: "protective_orders_cancelled",
      payload: { ticket_id: ticketId, cancelled },
    });
  }
}
