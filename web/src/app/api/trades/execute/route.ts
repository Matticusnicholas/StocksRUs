import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { tradeTickets, executedTrades, auditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { evaluate } from "@/lib/guardrails";
import { alpaca } from "@/lib/alpaca";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { ticket_id } = (await req.json()) as { ticket_id: number };
  if (!ticket_id) return NextResponse.json({ error: "ticket_id required" }, { status: 400 });

  const [ticket] = await db.select().from(tradeTickets).where(eq(tradeTickets.id, ticket_id)).limit(1);
  if (!ticket) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (ticket.status !== "pending") return NextResponse.json({ ok: true, already: ticket.status });

  const aiTicket = {
    action: ticket.action as "BUY" | "SELL" | "SKIP",
    symbol: ticket.symbol,
    dollar_size: Number(ticket.dollarSize),
    stop_loss: ticket.stopLoss != null ? Number(ticket.stopLoss) : null,
    take_profit: ticket.takeProfit != null ? Number(ticket.takeProfit) : null,
    confidence: Number(ticket.confidence ?? 0),
    rationale: "",
  };

  const verdict = await evaluate(aiTicket);
  if (!verdict.ok) {
    await db.update(tradeTickets).set({ status: "blocked", blockReason: verdict.reason }).where(eq(tradeTickets.id, ticket_id));
    await db.insert(auditLog).values({
      actor: "guardrail",
      action: "blocked",
      payload: { ticket_id, reason: verdict.reason },
    });
    return NextResponse.json({ ok: false, blocked: true, reason: verdict.reason });
  }

  const s = await getSettings();
  try {
    const order = await alpaca.submitNotional({
      symbol: ticket.symbol,
      side: ticket.action === "BUY" ? "buy" : "sell",
      notional: verdict.sized,
      extendedHours: s.allow_extended,
    });
    await db.insert(executedTrades).values({
      ticketId: ticket_id,
      alpacaOrderId: order.id,
      side: order.side,
      symbol: order.symbol,
      notional: verdict.sized.toFixed(2),
      filledQty: order.filled_qty,
      filledAvgPrice: order.filled_avg_price ?? null,
      status: order.status,
    });
    await db.update(tradeTickets).set({ status: "submitted" }).where(eq(tradeTickets.id, ticket_id));
    await db.insert(auditLog).values({
      actor: "alpaca",
      action: "order_submitted",
      payload: { ticket_id, order_id: order.id, symbol: order.symbol, notional: verdict.sized },
    });
    return NextResponse.json({ ok: true, order_id: order.id, status: order.status });
  } catch (e) {
    await db.update(tradeTickets).set({ status: "rejected", blockReason: (e as Error).message }).where(eq(tradeTickets.id, ticket_id));
    await db.insert(auditLog).values({
      actor: "alpaca",
      action: "submit_error",
      payload: { ticket_id, error: (e as Error).message },
    });
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}
