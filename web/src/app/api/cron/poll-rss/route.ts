import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { newsArticles, auditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { fetchFinancialNews } from "@/lib/rss-feeds";
import { juniorAnalyze } from "@/lib/ollama";
import { seniorQueue } from "@/lib/queue";
import { createHash } from "crypto";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST() {
  const t0 = Date.now();
  const items = await fetchFinancialNews(8);
  let newArticles = 0;
  let escalated = 0;

  for (const item of items) {
    const hash = createHash("sha256").update(item.link || item.title).digest("hex");

    // Dedup by content hash
    const [existing] = await db.select({ id: newsArticles.id })
      .from(newsArticles).where(eq(newsArticles.contentHash, hash)).limit(1);
    if (existing) continue;

    // Insert article
    let articleId: number;
    try {
      const [row] = await db.insert(newsArticles).values({
        source: item.source,
        url: item.link || `rss://${item.source}/${hash.slice(0, 12)}`,
        headline: item.title.slice(0, 1024),
        body: item.content,
        publishedAt: new Date(item.pubDate),
        fetchedAt: new Date(),
        contentHash: hash,
      }).$returningId();
      articleId = row.id;
      newArticles++;
    } catch {
      continue;
    }

    // Junior extracts tickers — no threshold gate, everything with tickers goes to senior
    try {
      const { verdict } = await juniorAnalyze({
        headline: item.title,
        body: item.content,
      });
      if (verdict.tickers.length) {
        for (const sym of verdict.tickers) {
          void seniorQueue.add(async () => {
            try {
              await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/senior/analyze`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ symbol: sym, trigger_article_id: articleId, trigger: "news" }),
                cache: "no-store",
              });
            } catch (e) {
              console.warn("[poll-rss] senior trigger failed:", (e as Error).message);
            }
          });
          escalated++;
        }
      }
    } catch (e) {
      console.warn("[poll-rss] junior failed:", (e as Error).message);
    }
  }

  await db.insert(auditLog).values({
    actor: "cron",
    action: "poll-rss",
    payload: { fetched: items.length, new: newArticles, escalated, latencyMs: Date.now() - t0 },
  });

  return NextResponse.json({ ok: true, fetched: items.length, new: newArticles, escalated });
}
