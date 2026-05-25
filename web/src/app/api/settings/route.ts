import { NextResponse } from "next/server";
import { getSettings, setManySettings, type GuardrailSettings } from "@/lib/settings";
import { db } from "@/lib/db/client";
import { tickersWatchlist, auditLog } from "@/lib/db/schema";
import { readMasterMd, writeMasterMd } from "@/lib/master-md";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const [s, watchlist, masterMd] = await Promise.all([
    getSettings(),
    db.select().from(tickersWatchlist),
    readMasterMd().catch(() => ""),
  ]);
  return NextResponse.json({ settings: s, watchlist, masterMd });
}

export async function POST(req: Request) {
  const body = (await req.json()) as {
    settings?: Partial<GuardrailSettings>;
    watchlist?: string[];
    masterMd?: string;
  };

  if (body.settings) {
    await setManySettings(body.settings);
    await db.insert(auditLog).values({ actor: "user", action: "settings_update", payload: body.settings as object });
  }

  if (body.watchlist) {
    const symbols = body.watchlist.map((s) => s.trim().toUpperCase()).filter(Boolean);
    const existing = await db.select().from(tickersWatchlist);
    const existingSet = new Set(existing.map((e) => e.symbol));
    const newSet = new Set(symbols);
    for (const sym of symbols) {
      if (!existingSet.has(sym))
        await db.insert(tickersWatchlist).values({ symbol: sym, enabled: true });
    }
    for (const e of existing) {
      if (!newSet.has(e.symbol)) await db.delete(tickersWatchlist).where(eq(tickersWatchlist.symbol, e.symbol));
    }
    await db.insert(auditLog).values({ actor: "user", action: "watchlist_update", payload: { watchlist: symbols } });
  }

  if (body.masterMd != null) {
    await writeMasterMd(body.masterMd);
    await db.insert(auditLog).values({ actor: "user", action: "master_md_update", payload: { length: body.masterMd.length } });
  }

  return NextResponse.json({ ok: true });
}
