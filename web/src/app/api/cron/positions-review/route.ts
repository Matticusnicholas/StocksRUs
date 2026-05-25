import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { tradeTickets, auditLog, newsArticles, juniorAnalyses, tickerNewsLinks } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { alpaca } from "@/lib/alpaca";
import { sidecar } from "@/lib/sidecar";
import { seniorReview } from "@/lib/openrouter";
import { seniorReviewLocal } from "@/lib/local-senior";
import { readMasterMd } from "@/lib/master-md";
import { getSettings } from "@/lib/settings";
import { annotatePositions, closePosition } from "@/lib/exits";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST() {
  const t0 = Date.now();
  const s = await getSettings();

  let positions;
  try {
    positions = await alpaca.positions();
  } catch (e) {
    await db.insert(auditLog).values({
      actor: "cron",
      action: "positions-review",
      payload: { error: `positions_fetch: ${(e as Error).message}` },
    });
    return NextResponse.json({ ok: false, error: "alpaca_unreachable" }, { status: 502 });
  }
  if (positions.length === 0) {
    return NextResponse.json({ ok: true, positions: 0, reviewed: 0 });
  }

  const annotated = await annotatePositions(positions);
  const masterMd = await readMasterMd();
  const reviewed: Array<{ symbol: string; decision: string; confidence: number; closed: boolean }> = [];

  for (const pos of annotated) {
    try {
      const snap = await sidecar.snapshot(pos.symbol);

      // Recent news links for this ticker (last 24h-ish), for context
      const links = await db
        .select({
          headline: newsArticles.headline,
          publishedAt: newsArticles.publishedAt,
          reason: juniorAnalyses.reason,
          score: juniorAnalyses.movementScore,
        })
        .from(tickerNewsLinks)
        .innerJoin(newsArticles, eq(newsArticles.id, tickerNewsLinks.articleId))
        .leftJoin(juniorAnalyses, eq(juniorAnalyses.articleId, tickerNewsLinks.articleId))
        .where(eq(tickerNewsLinks.symbol, pos.symbol))
        .orderBy(desc(newsArticles.publishedAt))
        .limit(5);
      const newsContext = links.length
        ? links.map((l) => `- ${l.publishedAt.toISOString?.() ?? l.publishedAt} (score ${l.score ?? "—"}): ${l.headline}`).join("\n")
        : "(no recent news for this symbol)";

      const pAlpaca = positions.find((p) => p.symbol === pos.symbol)!;
      const plpc = Number(pAlpaca.unrealized_plpc);

      const reviewArgs = {
        masterMd,
        symbol: pos.symbol,
        qty: pos.qty,
        avgEntry: pos.avgEntry,
        currentPrice: pos.currentPrice,
        unrealizedPl: pos.unrealizedPl,
        unrealizedPlpc: plpc,
        currentStop: pos.stopLoss,
        currentTarget: pos.takeProfit,
        techSnapshot: snap,
        newsContext,
      };
      const { review, promptTokens, completionTokens } =
        s.senior_provider === "ollama"
          ? await seniorReviewLocal({ ...reviewArgs, model: s.ollama_senior_model })
          : await seniorReview({ ...reviewArgs, model: s.senior_model });

      await db.insert(auditLog).values({
        actor: "senior",
        action: "position_review",
        payload: {
          symbol: pos.symbol,
          decision: review.decision,
          confidence: review.confidence,
          rationale: review.rationale,
          new_stop: review.new_stop_loss,
          new_target: review.new_take_profit,
          tokens: { in: promptTokens, out: completionTokens },
        },
      });

      // Apply stop/target updates if Grok proposed them and we have a ticket to update
      if ((review.new_stop_loss != null || review.new_take_profit != null) && pos.ticketId) {
        const patch: Partial<{ stopLoss: string; takeProfit: string }> = {};
        if (review.new_stop_loss != null) patch.stopLoss = review.new_stop_loss.toFixed(4);
        if (review.new_take_profit != null) patch.takeProfit = review.new_take_profit.toFixed(4);
        await db.update(tradeTickets).set(patch).where(eq(tradeTickets.id, pos.ticketId));
      }

      let closed = false;
      // Kill switch blocks new entries, never exits (Codex finding #2).
      if (review.decision === "CLOSE" && review.confidence >= s.min_confidence) {
        try {
          await closePosition(pos, "llm_close", review.rationale.slice(0, 200));
          closed = true;
        } catch (e) {
          console.warn(`[positions-review] close ${pos.symbol} failed:`, (e as Error).message);
        }
      }

      reviewed.push({ symbol: pos.symbol, decision: review.decision, confidence: review.confidence, closed });
    } catch (e) {
      console.warn(`[positions-review] ${pos.symbol}:`, (e as Error).message);
    }
  }

  await db.insert(auditLog).values({
    actor: "cron",
    action: "positions-review",
    payload: { positions: positions.length, reviewed: reviewed.length, results: reviewed, latencyMs: Date.now() - t0 },
  });

  return NextResponse.json({ ok: true, positions: positions.length, reviewed: reviewed.length, results: reviewed });
}
