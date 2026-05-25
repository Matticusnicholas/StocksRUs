import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { tickersWatchlist, auditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { sidecar } from "@/lib/sidecar";
import { computeStrength } from "@/lib/ta-strength";
import { isCrypto } from "@/lib/symbols";
import { getSettings } from "@/lib/settings";
import { seniorQueue } from "@/lib/queue";
import { alpaca } from "@/lib/alpaca";

export const dynamic = "force-dynamic";

// Market-hours split: full GPU throughput for whatever market is active.
//   Market OPEN  → scan equities only (stocks/ETFs have a limited window)
//   Market CLOSED → scan crypto only (24/7, runs overnight + weekends)
// This prevents competing for compute and lets each asset class get
// the full 5-min scan cycle to itself.
export async function POST() {
  const t0 = Date.now();
  const s = await getSettings();

  const all = await db.select().from(tickersWatchlist).where(eq(tickersWatchlist.enabled, true));

  // Determine which market to scan
  let marketOpen = false;
  try {
    const clock = await alpaca.clock();
    marketOpen = clock.is_open || s.allow_extended;
  } catch {
    // If Alpaca is unreachable, fall back to crypto
    marketOpen = false;
  }

  const symbols = marketOpen
    ? all.filter((t) => !isCrypto(t.symbol))   // equities during market hours
    : all.filter((t) => isCrypto(t.symbol));    // crypto during off-hours

  const mode = marketOpen ? "equities" : "crypto";

  let scanned = 0;
  let fired = 0;
  const fires: { symbol: string; score: number; bias: string; signals: string[] }[] = [];

  for (const t of symbols) {
    scanned++;
    try {
      const snap = await sidecar.snapshot(t.symbol);
      const strength = computeStrength(snap);
      if (strength.score >= s.senior_threshold) {
        fired++;
        fires.push({ symbol: t.symbol, score: strength.score, bias: strength.bias, signals: strength.signals });
        void seniorQueue.add(async () => {
          try {
            await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/senior/analyze`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ symbol: t.symbol, trigger: "ta-scan", ta_signals: strength.signals }),
              cache: "no-store",
            });
          } catch (e) {
            console.warn("[ta-scan] senior trigger failed:", (e as Error).message);
          }
        });
      }
    } catch (e) {
      console.warn(`[ta-scan] ${t.symbol}:`, (e as Error).message);
    }
  }

  await db.insert(auditLog).values({
    actor: "cron",
    action: "ta-scan",
    payload: { mode, scanned, fired, fires, latencyMs: Date.now() - t0 },
  });

  return NextResponse.json({ ok: true, mode, scanned, fired, fires });
}
