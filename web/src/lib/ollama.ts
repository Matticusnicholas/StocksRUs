import "server-only";
import { Ollama } from "ollama";

const host = process.env.OLLAMA_URL ?? "http://localhost:11434";
const juniorModel = process.env.OLLAMA_JUNIOR_MODEL ?? "gemma4:e2b";
const embedModel = process.env.OLLAMA_EMBED_MODEL ?? "nomic-embed-text";

export const ollama = new Ollama({ host });

export type JuniorVerdict = {
  tickers: string[];
  movement_score: number; // 0..1
  reason: string;
};

const JUNIOR_SYSTEM = `You are a junior financial-news triage assistant.
Given a single news article (headline + body), respond with STRICT JSON of shape:
{ "tickers": ["AAPL", ...], "movement_score": 0.00, "reason": "..." }

Rules:
- tickers: stock ticker symbols MENTIONED OR CLEARLY IMPLIED. Uppercase. Skip macro-only news (no specific company).
- movement_score: 0.00 to 1.00. How likely this news is to materially move at least one mentioned stock in the next 1-3 trading days. 0 = noise, 1 = clear catalyst (earnings beat/miss, guidance change, FDA, M&A, major contract, lawsuit, scandal).
- reason: ONE short sentence (≤ 200 chars) explaining why.
- If no tickers, return tickers=[] and movement_score=0.
- Output JSON ONLY. No prose, no markdown fences.`;

export async function juniorAnalyze(args: {
  headline: string;
  body: string;
  watchlistHint?: string[];
}): Promise<{ verdict: JuniorVerdict; latencyMs: number; model: string }> {
  const t0 = Date.now();
  const user = [
    args.watchlistHint && args.watchlistHint.length
      ? `Watchlist hint (prefer these if mentioned): ${args.watchlistHint.join(", ")}`
      : null,
    `HEADLINE: ${args.headline}`,
    args.body ? `BODY: ${args.body.slice(0, 4000)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const resp = await ollama.chat({
    model: juniorModel,
    format: "json",
    options: { temperature: 0.2 },
    messages: [
      { role: "system", content: JUNIOR_SYSTEM },
      { role: "user", content: user },
    ],
  });

  let parsed: JuniorVerdict;
  try {
    const raw = JSON.parse(resp.message.content);
    parsed = {
      tickers: Array.isArray(raw.tickers) ? raw.tickers.map((t: unknown) => String(t).toUpperCase()).slice(0, 10) : [],
      movement_score: Math.max(0, Math.min(1, Number(raw.movement_score) || 0)),
      reason: String(raw.reason ?? "").slice(0, 280),
    };
  } catch {
    parsed = { tickers: [], movement_score: 0, reason: "junior_parse_error" };
  }
  return { verdict: parsed, latencyMs: Date.now() - t0, model: juniorModel };
}

export async function embed(text: string): Promise<number[]> {
  const resp = await ollama.embeddings({ model: embedModel, prompt: text.slice(0, 8000) });
  return resp.embedding;
}

export async function ollamaUp(): Promise<boolean> {
  try {
    await ollama.list();
    return true;
  } catch {
    return false;
  }
}
