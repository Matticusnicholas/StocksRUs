import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { newsArticles, juniorAnalyses } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { parseJson } from "@/lib/db/json";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(200, Number(url.searchParams.get("limit") ?? 50));

  const rows = await db
    .select({
      id: newsArticles.id,
      source: newsArticles.source,
      url: newsArticles.url,
      headline: newsArticles.headline,
      body: newsArticles.body,
      publishedAt: newsArticles.publishedAt,
      fetchedAt: newsArticles.fetchedAt,
      tickers: juniorAnalyses.tickers,
      movementScore: juniorAnalyses.movementScore,
      reason: juniorAnalyses.reason,
      isDuplicateOf: juniorAnalyses.isDuplicateOf,
    })
    .from(newsArticles)
    .leftJoin(juniorAnalyses, eq(juniorAnalyses.articleId, newsArticles.id))
    .orderBy(desc(newsArticles.publishedAt))
    .limit(limit);

  const articles = rows.map((r) => ({
    ...r,
    tickers: parseJson<string[]>(r.tickers, []),
  }));

  return NextResponse.json({ articles });
}
