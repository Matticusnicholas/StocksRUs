import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { seniorAnalyses, tradeTickets, juniorAnalyses, newsArticles, auditLog, tickerNewsLinks } from "@/lib/db/schema";
import { eq, and, gte, desc } from "drizzle-orm";
import { sidecar } from "@/lib/sidecar";
import { seniorAnalyze } from "@/lib/openrouter";
import { seniorAnalyzeLocal } from "@/lib/local-senior";
import { readMasterMd } from "@/lib/master-md";
import { getSettings } from "@/lib/settings";
import { resolvePerTradeCap } from "@/lib/sizing";
import { isCrypto } from "@/lib/symbols";
import { computeConfidence } from "@/lib/compute-confidence";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const RECENT_WINDOW_MS = 5 * 60 * 1000;

export async function POST(req: Request) {
  const { symbol, trigger_article_id, trigger, ta_signals } = (await req.json()) as {
    symbol: string;
    trigger_article_id?: number;
    trigger?: "news" | "ta-scan" | "manual";
    ta_signals?: string[];
  };
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const SYM = symbol.toUpperCase();

  // Throttle: skip if a senior analysis ran for this symbol in the last 30min
  const recent = await db
    .select()
    .from(seniorAnalyses)
    .where(and(eq(seniorAnalyses.symbol, SYM), gte(seniorAnalyses.createdAt, new Date(Date.now() - RECENT_WINDOW_MS))))
    .orderBy(desc(seniorAnalyses.createdAt))
    .limit(1);
  if (recent.length) return NextResponse.json({ ok: true, throttled: true, lastId: recent[0].id });

  const s = await getSettings();

  // Build news context: this trigger article + most-recent few articles linking this ticker
  const newsCtx: string[] = [];
  if (trigger_article_id) {
    const [a] = await db.select().from(newsArticles).where(eq(newsArticles.id, trigger_article_id)).limit(1);
    const [j] = a
      ? await db.select().from(juniorAnalyses).where(eq(juniorAnalyses.articleId, a.id)).limit(1)
      : [];
    if (a) newsCtx.push(`[TRIGGER] ${a.publishedAt.toISOString?.() ?? a.publishedAt} — ${a.headline}\n${a.body ?? ""}\nJunior: ${j?.reason ?? ""}`);
  }
  // Recent links for this symbol
  const links = await db
    .select({
      headline: newsArticles.headline,
      body: newsArticles.body,
      publishedAt: newsArticles.publishedAt,
      reason: juniorAnalyses.reason,
      score: juniorAnalyses.movementScore,
    })
    .from(tickerNewsLinks)
    .innerJoin(newsArticles, eq(newsArticles.id, tickerNewsLinks.articleId))
    .leftJoin(juniorAnalyses, eq(juniorAnalyses.articleId, tickerNewsLinks.articleId))
    .where(eq(tickerNewsLinks.symbol, SYM))
    .orderBy(desc(newsArticles.publishedAt))
    .limit(5);
  for (const l of links) {
    newsCtx.push(`- ${l.publishedAt.toISOString?.() ?? l.publishedAt} (score ${l.score ?? "—"}): ${l.headline}`);
  }
  let newsContext = newsCtx.join("\n\n");
  if (!newsContext) {
    if (trigger === "ta-scan" && ta_signals?.length) {
      newsContext = `(NO news catalyst — triggered by TA scan)\nTechnical signals detected: ${ta_signals.join("; ")}\nAnalyze on technicals alone. Do NOT manufacture a news narrative.`;
    } else {
      newsContext = "(no specific news; senior was triggered manually — analyze on technicals alone)";
    }
  }

  // Sidecar tech snapshot
  let snap;
  try {
    snap = await sidecar.snapshot(SYM);
  } catch (e) {
    return NextResponse.json({ error: `sidecar_unreachable: ${(e as Error).message}` }, { status: 502 });
  }

  // Pre-senior data-quality gate: don't burn ~10k tokens on a guaranteed SKIP.
  // Grok needs at minimum a usable ATR (for stop sizing) and an RSI read.
  const ind = snap.indicators;
  const lastVol = snap.candles[snap.candles.length - 1]?.v ?? 0;
  const avgVol = snap.candles.length > 0
    ? snap.candles.reduce((s, c) => s + c.v, 0) / snap.candles.length
    : 0;
  const badReasons: string[] = [];
  if (ind.atr14 == null || !(ind.atr14 > 0)) badReasons.push("atr_unusable");
  if (ind.rsi14 == null) badReasons.push("rsi_missing");
  if (!(lastVol > 0)) badReasons.push("zero_volume_last_bar");
  // Min avg volume: reject ultra-illiquid tokens where price data is garbage
  if (avgVol < 1000 && ind.last_close < 1) badReasons.push("illiquid_micro_token");
  if (badReasons.length) {
    await db.insert(auditLog).values({
      actor: "senior",
      action: "pre_senior_skip_bad_data",
      payload: { symbol: SYM, reasons: badReasons, asof: snap.asof },
    });
    return NextResponse.json({ ok: true, pre_skipped: true, reasons: badReasons });
  }

  const masterMd = await readMasterMd();

  let sizing;
  try {
    sizing = await resolvePerTradeCap();
  } catch (e) {
    return NextResponse.json({ error: `alpaca_account_unreachable: ${(e as Error).message}` }, { status: 502 });
  }

  let llmResult;
  let usedModel: string;
  try {
    if (s.senior_provider === "ollama") {
      const r = await seniorAnalyzeLocal({
        model: s.ollama_senior_model,
        masterMd,
        symbol: SYM,
        newsContext,
        techSnapshot: snap,
        perTradeCap: sizing.cap,
        accountEquity: sizing.equity,
        perTradePct: sizing.pct,
        minConfidence: s.min_confidence,
      });
      llmResult = { ticket: r.ticket, promptTokens: r.promptTokens, completionTokens: r.completionTokens };
      usedModel = r.model;
    } else {
      const r = await seniorAnalyze({
        model: s.senior_model,
        masterMd,
        symbol: SYM,
        newsContext,
        techSnapshot: snap,
        perTradeCap: sizing.cap,
        accountEquity: sizing.equity,
        perTradePct: sizing.pct,
        minConfidence: s.min_confidence,
      });
      llmResult = r;
      usedModel = s.senior_model;
    }
  } catch (e) {
    await db.insert(auditLog).values({
      actor: "senior",
      action: "llm_error",
      payload: { symbol: SYM, provider: s.senior_provider, error: (e as Error).message },
    });
    return NextResponse.json({ error: `llm_failed: ${(e as Error).message}` }, { status: 502 });
  }

  const { ticket, promptTokens, completionTokens } = llmResult;

  // Override LLM confidence with server-computed value from raw sidecar data.
  // The LLM picks direction (BUY/SELL/SKIP). We compute how strong the setup is.
  // No more anchoring — confidence is pure math from indicators.
  const hasNews = newsContext !== "(no specific news; senior was triggered manually — analyze on technicals alone)"
    && !newsContext.includes("NO news catalyst");
  ticket.confidence = computeConfidence(
    snap,
    ticket.action as "BUY" | "SELL" | "SKIP",
    hasNews,
    !isCrypto(SYM),
  );

  // Band-pass confidence filter: only trade in the 0.5–0.7 range.
  // Data shows 0.70 conf trades avg +$20/trade while 0.85 conf avg -$19/trade.
  // Overconfident LLM calls are traps, not alpha.
  if (ticket.action !== "SKIP" && ticket.confidence > s.max_confidence) {
    ticket.action = "SKIP";
    ticket.rationale = `[auto-skip] conf ${ticket.confidence.toFixed(2)} > max ${s.max_confidence}. ` + ticket.rationale;
  }

  // Block shorts on crypto — Alpaca doesn't support crypto shorting.
  // Equities can short once added to the watchlist.
  if (ticket.action === "SELL" && isCrypto(SYM)) {
    ticket.action = "SKIP";
    ticket.rationale = `[auto-skip] short blocked on crypto (${SYM}). ` + ticket.rationale;
  }

  // Post-LLM sanity check: fix obviously wrong TP/SL before storing.
  // Catches cases like SKY/USD where Qwen set TP below entry for a LONG.
  const currentPrice = ind.last_close;
  if (ticket.action === "BUY") {
    if (ticket.take_profit != null && ticket.take_profit <= currentPrice) {
      ticket.take_profit = currentPrice * 1.007; // default to +0.7%
    }
    if (ticket.stop_loss != null && ticket.stop_loss > currentPrice) {
      ticket.stop_loss = currentPrice * 0.995; // default to -0.5%
    }
    // Cap max distance: TP no more than 2% away, SL no more than 1% away
    if (ticket.take_profit != null && (ticket.take_profit - currentPrice) / currentPrice > 0.02) {
      ticket.take_profit = currentPrice * 1.01;
    }
    if (ticket.stop_loss != null && (currentPrice - ticket.stop_loss) / currentPrice > 0.01) {
      ticket.stop_loss = currentPrice * 0.995;
    }
  } else if (ticket.action === "SELL") {
    if (ticket.take_profit != null && ticket.take_profit >= currentPrice) {
      ticket.take_profit = currentPrice * 0.993;
    }
    if (ticket.stop_loss != null && ticket.stop_loss < currentPrice) {
      ticket.stop_loss = currentPrice * 1.005;
    }
    if (ticket.take_profit != null && (currentPrice - ticket.take_profit) / currentPrice > 0.02) {
      ticket.take_profit = currentPrice * 0.99;
    }
    if (ticket.stop_loss != null && (ticket.stop_loss - currentPrice) / currentPrice > 0.01) {
      ticket.stop_loss = currentPrice * 1.005;
    }
  }

  const now = new Date();
  const [saRow] = await db
    .insert(seniorAnalyses)
    .values({
      symbol: SYM,
      triggerArticleId: trigger_article_id ?? null,
      model: usedModel,
      techSnapshot: snap as unknown as object,
      promptTokens,
      completionTokens,
      ticket: ticket as unknown as object,
      rationale: ticket.rationale,
      confidence: ticket.confidence.toFixed(2),
      createdAt: now,
    })
    .$returningId();

  const [ttRow] = await db
    .insert(tradeTickets)
    .values({
      seniorAnalysisId: saRow.id,
      action: ticket.action,
      symbol: SYM,
      dollarSize: ticket.dollar_size.toFixed(2),
      stopLoss: ticket.stop_loss != null ? ticket.stop_loss.toFixed(4) : null,
      takeProfit: ticket.take_profit != null ? ticket.take_profit.toFixed(4) : null,
      confidence: ticket.confidence.toFixed(2),
      status: ticket.action === "SKIP" ? "skipped" : "pending",
      createdAt: now,
    })
    .$returningId();

  await db.insert(auditLog).values({
    actor: "senior",
    action: "ticket_created",
    payload: { symbol: SYM, action: ticket.action, confidence: ticket.confidence, ticket_id: ttRow.id },
  });

  if (ticket.action !== "SKIP") {
    try {
      await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/trades/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket_id: ttRow.id }),
        cache: "no-store",
      });
    } catch (e) {
      console.warn("[senior] execute trigger failed:", (e as Error).message);
    }
  }

  return NextResponse.json({ ok: true, senior_id: saRow.id, ticket_id: ttRow.id, ticket });
}
