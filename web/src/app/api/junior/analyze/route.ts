import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { newsArticles, juniorAnalyses, tickerNewsLinks, tickersWatchlist, auditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { juniorAnalyze } from "@/lib/ollama";
import { embed } from "@/lib/ollama";
import { findNearDuplicate, packEmbedding } from "@/lib/dedup";
import { getSettings } from "@/lib/settings";
import { seniorQueue } from "@/lib/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const { article_id } = (await req.json()) as { article_id: number };
  if (!article_id) return NextResponse.json({ error: "article_id required" }, { status: 400 });

  const [article] = await db.select().from(newsArticles).where(eq(newsArticles.id, article_id)).limit(1);
  if (!article) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // Already analyzed?
  const existing = await db.select().from(juniorAnalyses).where(eq(juniorAnalyses.articleId, article_id)).limit(1);
  if (existing.length) return NextResponse.json({ ok: true, cached: true, id: existing[0].id });

  // Embedding + near-dup check
  let embedding: number[] | null = null;
  let isDupOf: number | null = null;
  try {
    embedding = await embed(`${article.headline}\n${article.body ?? ""}`);
    const dup = await findNearDuplicate(embedding, article.id);
    if (dup) isDupOf = dup.articleId;
    await db.update(newsArticles).set({ embedding: packEmbedding(embedding) }).where(eq(newsArticles.id, article_id));
  } catch (e) {
    console.warn("[junior] embed failed:", (e as Error).message);
  }

  if (isDupOf) {
    const [row] = await db
      .insert(juniorAnalyses)
      .values({
        articleId: article_id,
        isDuplicateOf: isDupOf,
        tickers: [],
        movementScore: "0.00",
        reason: "near_duplicate",
        model: "dedup",
        latencyMs: 0,
      })
      .$returningId();
    return NextResponse.json({ ok: true, duplicate: true, of: isDupOf, id: row.id });
  }

  const watchlist = await db.select().from(tickersWatchlist).where(eq(tickersWatchlist.enabled, true));
  const hint = watchlist.map((w) => w.symbol);

  const { verdict, latencyMs, model } = await juniorAnalyze({
    headline: article.headline,
    body: article.body ?? "",
    watchlistHint: hint,
  });

  // Normalize: junior often outputs crypto base symbols ("BTC") but the
  // watchlist uses Alpaca canonical form ("BTC/USD"). Map bases → full form
  // when there's an unambiguous match in the watchlist.
  const baseToFull = new Map<string, string>();
  for (const w of watchlist) {
    const slash = w.symbol.indexOf("/");
    if (slash > 0) baseToFull.set(w.symbol.slice(0, slash).toUpperCase(), w.symbol.toUpperCase());
  }
  const normalizedTickers = Array.from(
    new Set(
      verdict.tickers.map((t) => {
        const up = t.toUpperCase();
        return baseToFull.get(up) ?? up;
      }),
    ),
  );

  const [row] = await db
    .insert(juniorAnalyses)
    .values({
      articleId: article_id,
      isDuplicateOf: null,
      tickers: normalizedTickers,
      movementScore: verdict.movement_score.toFixed(2),
      reason: verdict.reason,
      model,
      latencyMs,
    })
    .$returningId();

  for (const sym of normalizedTickers) {
    try {
      await db.insert(tickerNewsLinks).values({ articleId: article_id, symbol: sym }).onDuplicateKeyUpdate({ set: { symbol: sym } });
    } catch {
      /* ignore */
    }
  }

  // No threshold gate — every article with tickers goes to senior. Junior is
  // just for ticker extraction now, not gatekeeping. Senior LLM is local/free.
  if (normalizedTickers.length) {
    for (const sym of normalizedTickers) {
      void seniorQueue.add(async () => {
        try {
          await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/senior/analyze`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ symbol: sym, trigger_article_id: article_id }),
            cache: "no-store",
          });
        } catch (e) {
          console.warn("[junior] senior trigger failed:", (e as Error).message);
        }
      });
    }
  }

  await db.insert(auditLog).values({
    actor: "junior",
    action: "analyze",
    payload: { article_id, score: verdict.movement_score, tickers: verdict.tickers, latencyMs },
  });

  return NextResponse.json({ ok: true, id: row.id, verdict });
}
