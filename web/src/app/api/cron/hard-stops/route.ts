import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { executedTrades, auditLog } from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { alpaca } from "@/lib/alpaca";
import { annotatePositions, evaluateHardStop, closePosition, recentlyExited } from "@/lib/exits";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Fast loop: every 30s, check each open position against its stored
// stop_loss / take_profit. If price violates, market-close immediately.
// No LLM call — this is the deterministic safety net.
export async function POST() {
  const t0 = Date.now();
  const s = await getSettings();
  if (s.kill_switch) {
    // Even with kill switch on, hard stops should still fire — kill switch
    // blocks new entries, not exits.
  }

  let positions;
  try {
    positions = await alpaca.positions();
  } catch (e) {
    return NextResponse.json({ ok: false, error: `alpaca_unreachable: ${(e as Error).message}` }, { status: 502 });
  }
  if (positions.length === 0) return NextResponse.json({ ok: true, positions: 0, exits: 0 });

  const annotated = await annotatePositions(positions);
  const exits: Array<{ symbol: string; reason: string; detail: string }> = [];

  const maxHoldMs = s.max_hold_hours > 0 ? s.max_hold_hours * 3600 * 1000 : 0;

  for (const info of annotated) {
    if (await recentlyExited(info.symbol, 60_000)) continue;

    // 1. Max-hold-time check: close positions open longer than max_hold_hours
    if (maxHoldMs > 0 && info.ticketId) {
      const [fill] = await db.select({ filledAt: executedTrades.filledAt })
        .from(executedTrades)
        .where(and(eq(executedTrades.symbol, info.symbol), eq(executedTrades.side, info.qty > 0 ? "buy" : "sell")))
        .orderBy(desc(executedTrades.submittedAt))
        .limit(1);
      if (fill?.filledAt) {
        const age = Date.now() - new Date(fill.filledAt).getTime();
        if (age > maxHoldMs) {
          try {
            await closePosition(info, "stop_loss", `max_hold_time ${(age / 3600000).toFixed(1)}h > ${s.max_hold_hours}h limit`);
            exits.push({ symbol: info.symbol, reason: "max_hold_time", detail: `${(age / 3600000).toFixed(1)}h` });
          } catch (e) {
            await db.insert(auditLog).values({
              actor: "system", action: "hard_stop_error",
              payload: { symbol: info.symbol, error: (e as Error).message },
            });
          }
          continue;
        }
      }
    }

    // 2. Stop-loss / take-profit price check
    // If Alpaca has a native trailing/stop order on file, let Alpaca handle it.
    if (info.alpacaStopOrderId && info.stopOrderKind && info.stopOrderKind !== "cron") continue;
    const decision = evaluateHardStop(info);
    if (!decision.shouldExit) continue;
    try {
      await closePosition(info, decision.reason!, decision.detail ?? "");
      exits.push({ symbol: info.symbol, reason: decision.reason!, detail: decision.detail ?? "" });
    } catch (e) {
      await db.insert(auditLog).values({
        actor: "system",
        action: "hard_stop_error",
        payload: { symbol: info.symbol, error: (e as Error).message },
      });
    }
  }

  if (exits.length) {
    await db.insert(auditLog).values({
      actor: "system",
      action: "hard_stops_tick",
      payload: { positions: positions.length, exits, latencyMs: Date.now() - t0 },
    });
  }

  return NextResponse.json({ ok: true, positions: positions.length, exits: exits.length, details: exits });
}
