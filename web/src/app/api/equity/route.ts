import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { positionsSnapshot } from "@/lib/db/schema";
import { desc, sql } from "drizzle-orm";
import { sidecar, type Candle } from "@/lib/sidecar";

export const dynamic = "force-dynamic";

function pctReturn(candles: Candle[], startT: number, endT: number): Array<{ t: number; pct: number }> {
  const filtered = candles.filter((c) => c.t * 1000 >= startT && c.t * 1000 <= endT);
  if (!filtered.length) return [];
  const base = filtered[0].c;
  if (base === 0) return [];
  return filtered.map((c) => ({ t: c.t * 1000, pct: ((c.c - base) / base) * 100 }));
}

export async function GET() {
  const rows = await db
    .select({
      snapshotAt: positionsSnapshot.snapshotAt,
      equity: sql<string>`MAX(${positionsSnapshot.equity})`,
      cash: sql<string>`MAX(${positionsSnapshot.cash})`,
    })
    .from(positionsSnapshot)
    .groupBy(positionsSnapshot.snapshotAt)
    .orderBy(desc(positionsSnapshot.snapshotAt))
    .limit(500);

  const points = rows.reverse().map((r) => ({
    t: new Date(r.snapshotAt).getTime(),
    equity: Number(r.equity ?? 0),
    cash: Number(r.cash ?? 0),
  }));

  // Compute portfolio % return
  const baseEquity = points[0]?.equity || 1;
  const portfolioPct = points.map((p) => ({
    t: p.t,
    pct: ((p.equity - baseEquity) / baseEquity) * 100,
  }));

  // Fetch BTC and SPY benchmarks over the same time range
  const startT = points[0]?.t ?? Date.now();
  const endT = points[points.length - 1]?.t ?? Date.now();
  const spanDays = Math.max(1, Math.ceil((endT - startT) / 86400000));
  const period = spanDays <= 5 ? "5d" : spanDays <= 30 ? "30d" : "90d";
  const interval = spanDays <= 5 ? "1h" : "1d";

  let btcPct: Array<{ t: number; pct: number }> = [];
  let spyPct: Array<{ t: number; pct: number }> = [];
  try {
    const btc = await sidecar.ohlcv("BTC/USD", period, interval);
    btcPct = pctReturn(btc.candles, startT, endT + 86400000);
  } catch { /* sidecar may not have BTC */ }
  try {
    const spy = await sidecar.ohlcv("SPY", period, interval);
    spyPct = pctReturn(spy.candles, startT, endT + 86400000);
  } catch { /* sidecar may not have SPY */ }

  return NextResponse.json({ points, portfolioPct, btcPct, spyPct });
}
