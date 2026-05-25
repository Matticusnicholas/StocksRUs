import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { auditLog } from "@/lib/db/schema";
import { fetchWSBPosts } from "@/lib/rss-feeds";
import { ollama } from "@/lib/ollama";
import { seniorQueue } from "@/lib/queue";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// INVERSE WSB MODE
// 1. Scrape r/wallstreetbets via RSS
// 2. Extract tickers + sentiment (bullish/bearish) via local LLM
// 3. REVERSE the sentiment:
//    - WSB bullish → we flag as SHORT candidate (or avoid longs)
//    - WSB bearish → we flag as BUY candidate
// 4. Fire senior analysis with the inverse bias

const WSB_EXTRACT_PROMPT = `You are analyzing a WallStreetBets post. Extract:
1. Stock ticker(s) mentioned (uppercase, e.g., GME, TSLA)
2. WSB sentiment: is the post BULLISH or BEARISH on those tickers?
3. Conviction: how strong is the sentiment? (low/medium/high based on emoji count, caps, exclamation marks)

Reply with STRICT JSON only:
{"tickers": ["GME"], "wsb_sentiment": "bullish", "conviction": "high"}

If no specific ticker is mentioned or it's a meme/shitpost with no real thesis, return:
{"tickers": [], "wsb_sentiment": "none", "conviction": "none"}`;

type WSBExtract = {
  tickers: string[];
  wsb_sentiment: "bullish" | "bearish" | "none";
  conviction: "low" | "medium" | "high" | "none";
};

export async function POST() {
  const t0 = Date.now();
  const s = await getSettings();

  if (!s.inverse_wsb) {
    return NextResponse.json({ ok: true, disabled: true });
  }

  const posts = await fetchWSBPosts();
  let analyzed = 0;
  let inversed = 0;
  const signals: Array<{ ticker: string; wsb: string; inverse: string; conviction: string }> = [];

  const model = process.env.OLLAMA_JUNIOR_MODEL ?? "gemma4:e2b";

  for (const post of posts.slice(0, 15)) {
    try {
      const resp = await ollama.chat({
        model,
        format: "json",
        options: { temperature: 0.1, num_ctx: 4096 },
        messages: [
          { role: "system", content: WSB_EXTRACT_PROMPT },
          { role: "user", content: `TITLE: ${post.title}\n\nBODY: ${post.content.slice(0, 2000)}` },
        ],
      });

      const extract: WSBExtract = JSON.parse(resp.message?.content ?? "{}");
      analyzed++;

      if (!extract.tickers?.length || extract.wsb_sentiment === "none") continue;

      // THE INVERSE: flip the sentiment
      const inverseSentiment = extract.wsb_sentiment === "bullish" ? "bearish" : "bullish";
      const inverseAction = inverseSentiment === "bullish" ? "BUY" : "SELL";

      for (const ticker of extract.tickers) {
        const sym = ticker.toUpperCase();
        signals.push({
          ticker: sym,
          wsb: extract.wsb_sentiment,
          inverse: inverseSentiment,
          conviction: extract.conviction,
        });

        // Only fire senior for medium/high conviction WSB posts
        if (extract.conviction === "low") continue;

        inversed++;
        void seniorQueue.add(async () => {
          try {
            await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/senior/analyze`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symbol: sym,
                trigger: "wsb-inverse",
                ta_signals: [
                  `WSB is ${extract.wsb_sentiment} (${extract.conviction} conviction) → INVERSE: consider ${inverseAction}`,
                  `Source: "${post.title.slice(0, 100)}"`,
                ],
              }),
              cache: "no-store",
            });
          } catch (e) {
            console.warn("[poll-wsb] senior trigger failed:", (e as Error).message);
          }
        });
      }
    } catch (e) {
      console.warn("[poll-wsb] extract failed:", (e as Error).message?.slice(0, 80));
    }
  }

  await db.insert(auditLog).values({
    actor: "cron",
    action: "poll-wsb",
    payload: { posts: posts.length, analyzed, inversed, signals, latencyMs: Date.now() - t0 },
  });

  return NextResponse.json({ ok: true, posts: posts.length, analyzed, inversed, signals });
}
