import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { newsArticles, tickersWatchlist, auditLog } from "@/lib/db/schema";
import { getCompanyNews, getGeneralNews, getCryptoNews, ymd, type FinnhubArticle } from "@/lib/finnhub";
import { contentHash } from "@/lib/dedup";
import { eq, and } from "drizzle-orm";
import { juniorQueue } from "@/lib/queue";
import { isCrypto } from "@/lib/symbols";

export const dynamic = "force-dynamic";

let generalCountdown = 0; // every 5th tick (~5min) also pull general

async function persist(article: FinnhubArticle): Promise<number | null> {
  const hash = contentHash(article.headline, article.summary);
  try {
    const inserted = await db
      .insert(newsArticles)
      .values({
        source: article.source.slice(0, 64),
        url: article.url.slice(0, 1024),
        headline: article.headline.slice(0, 1024),
        body: article.summary,
        publishedAt: new Date(article.datetime * 1000),
        contentHash: hash,
        rawJson: article as unknown as object,
      })
      .onDuplicateKeyUpdate({ set: { headline: article.headline.slice(0, 1024) } });
    const inserted2 = inserted as unknown as { insertId?: number } | Array<{ insertId?: number }>;
    const insertId = Array.isArray(inserted2) ? inserted2[0]?.insertId : inserted2.insertId;
    const id = Number(insertId);
    return id || null;
  } catch (e) {
    console.warn("[poll-news] insert failed:", (e as Error).message);
    return null;
  }
}

async function enqueueJunior(articleId: number) {
  void juniorQueue.add(async () => {
    try {
      await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/junior/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ article_id: articleId }),
        cache: "no-store",
      });
    } catch (e) {
      console.warn("[poll-news] junior trigger failed:", (e as Error).message);
    }
  });
}

export async function POST() {
  const t0 = Date.now();
  const tickers = await db.select().from(tickersWatchlist).where(eq(tickersWatchlist.enabled, true));

  const today = new Date();
  const weekAgo = new Date(Date.now() - 7 * 86400_000);
  const articles: FinnhubArticle[] = [];

  // Partition watchlist: per-symbol /company-news for equities, /news?category=crypto once for the whole crypto basket
  const equitySymbols = tickers.filter((t) => !isCrypto(t.symbol));
  const hasCrypto = tickers.some((t) => isCrypto(t.symbol));

  for (const t of equitySymbols) {
    try {
      const news = await getCompanyNews(t.symbol, ymd(weekAgo), ymd(today));
      articles.push(...news.slice(0, 25));
    } catch (e) {
      console.warn(`[poll-news] ${t.symbol}:`, (e as Error).message);
    }
  }

  if (hasCrypto) {
    try {
      const crypto = await getCryptoNews();
      articles.push(...crypto.slice(0, 50));
    } catch (e) {
      console.warn("[poll-news] crypto:", (e as Error).message);
    }
  }

  generalCountdown--;
  if (generalCountdown <= 0) {
    generalCountdown = 5;
    try {
      const gen = await getGeneralNews();
      articles.push(...gen.slice(0, 50));
    } catch (e) {
      console.warn("[poll-news] general:", (e as Error).message);
    }
  }

  let inserted = 0;
  const seenUrls = new Set<string>();
  for (const a of articles) {
    if (seenUrls.has(a.url)) continue;
    seenUrls.add(a.url);
    const id = await persist(a);
    if (id) {
      inserted++;
      await enqueueJunior(id);
    }
  }

  await db.insert(auditLog).values({
    actor: "cron",
    action: "poll-news",
    payload: { tickers: tickers.length, fetched: articles.length, inserted, latencyMs: Date.now() - t0 },
  });

  return NextResponse.json({ ok: true, tickers: tickers.length, fetched: articles.length, inserted });
}
