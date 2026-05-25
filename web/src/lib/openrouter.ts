import "server-only";
import { z } from "zod";
import { toCaveman } from "./caveman";

const BASE = "https://openrouter.ai/api/v1";

export type SeniorModel = "grok-4.3" | "grok-4.20";

const MODEL_SLUGS: Record<SeniorModel, string> = {
  "grok-4.3": "x-ai/grok-4.3",
  "grok-4.20": "x-ai/grok-4.20",
};

export const TradeTicketSchema = z.object({
  action: z.enum(["BUY", "SELL", "SKIP"]),
  symbol: z.string().min(1).max(16),
  dollar_size: z.number().min(0),
  stop_loss: z.number().nullable().optional(),
  take_profit: z.number().nullable().optional(),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1).max(4000),
});
export type TradeTicketAI = z.infer<typeof TradeTicketSchema>;

const TRADE_TICKET_JSON_SCHEMA = {
  name: "TradeTicket",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["action", "symbol", "dollar_size", "stop_loss", "take_profit", "confidence", "rationale"],
    properties: {
      action: { type: "string", enum: ["BUY", "SELL", "SKIP"] },
      symbol: { type: "string", minLength: 1, maxLength: 16 },
      dollar_size: { type: "number", minimum: 0 },
      stop_loss: { type: ["number", "null"] },
      take_profit: { type: ["number", "null"] },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      rationale: { type: "string", minLength: 1, maxLength: 4000 },
    },
  },
} as const;

function key() {
  const k = process.env.OPENROUTER_API_KEY;
  if (!k) throw new Error("OPENROUTER_API_KEY not set");
  return k;
}

export const ExitReviewSchema = z.object({
  decision: z.enum(["HOLD", "CLOSE"]),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1).max(2000),
  new_stop_loss: z.number().nullable().optional(),    // Grok may want to tighten/loosen
  new_take_profit: z.number().nullable().optional(),
});
export type ExitReviewAI = z.infer<typeof ExitReviewSchema>;

const EXIT_REVIEW_JSON_SCHEMA = {
  name: "ExitReview",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["decision", "confidence", "rationale", "new_stop_loss", "new_take_profit"],
    properties: {
      decision: { type: "string", enum: ["HOLD", "CLOSE"] },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      rationale: { type: "string", minLength: 1, maxLength: 2000 },
      new_stop_loss: { type: ["number", "null"] },
      new_take_profit: { type: ["number", "null"] },
    },
  },
} as const;

export async function seniorReview(args: {
  model: SeniorModel;
  masterMd: string;
  symbol: string;
  qty: number;
  avgEntry: number;
  currentPrice: number;
  unrealizedPl: number;
  unrealizedPlpc: number;
  currentStop: number | null;
  currentTarget: number | null;
  techSnapshot: object;
  newsContext: string;
}): Promise<{
  review: ExitReviewAI;
  promptTokens: number | null;
  completionTokens: number | null;
}> {
  const system = `YOU SENIOR QUANT TRADER. REVIEW OPEN POS. HOLD or CLOSE only — no new trades.
CLOSE need conf ≥ 0.6 else HOLD.
May propose new stop_loss / take_profit to tighten or trail.
Follow master.md rules. If thesis intact, HOLD.
Reply JSON only. NO FLUFF. NO EXPLAIN OUTSIDE JSON. rationale ≤ 2 short lines.`;

  const direction = args.qty > 0 ? "LONG" : "SHORT";
  const user = [
    "=== TA REFERENCE (master.md) ===",
    toCaveman(args.masterMd),
    "",
    `=== POSITION UNDER REVIEW ===`,
    `Symbol:        ${args.symbol}`,
    `Direction:     ${direction}`,
    `Qty:           ${args.qty}`,
    `Avg entry:     ${args.avgEntry}`,
    `Current price: ${args.currentPrice}`,
    `Unrealized PL: $${args.unrealizedPl.toFixed(2)} (${(args.unrealizedPlpc * 100).toFixed(2)}%)`,
    `Current stop:  ${args.currentStop ?? "(none set)"}`,
    `Current target:${args.currentTarget ?? "(none set)"}`,
    "",
    "=== RECENT NEWS / CONTEXT ===",
    args.newsContext || "(no recent news)",
    "",
    "=== TECHNICAL SNAPSHOT (current) ===",
    JSON.stringify(args.techSnapshot, null, 2),
    "",
    "=== TASK ===",
    "Decide HOLD or CLOSE. To update stop/target without exiting, return HOLD + new values. rationale: trend, momentum, vol, pattern, conflu, risk — terse.",
  ].join("\n");

  const body = {
    model: MODEL_SLUGS[args.model],
    temperature: 0.3,
    response_format: { type: "json_schema", json_schema: EXIT_REVIEW_JSON_SCHEMA },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };

  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.OPENROUTER_REFERER ?? "http://localhost:3000",
      "X-Title": process.env.OPENROUTER_TITLE ?? "StocksRUs",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`OpenRouter ${res.status}: ${t.slice(0, 400)}`);
  }
  const json = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const raw = json.choices?.[0]?.message?.content ?? "";
  const review = ExitReviewSchema.parse(JSON.parse(raw));
  return {
    review,
    promptTokens: json.usage?.prompt_tokens ?? null,
    completionTokens: json.usage?.completion_tokens ?? null,
  };
}

export async function seniorAnalyze(args: {
  model: SeniorModel;
  masterMd: string;
  symbol: string;
  newsContext: string;
  techSnapshot: object;
  perTradeCap: number;
  accountEquity: number;
  perTradePct: number;
  minConfidence: number;
}): Promise<{
  ticket: TradeTicketAI;
  promptTokens: number | null;
  completionTokens: number | null;
}> {
  const pctStr = (args.perTradePct * 100).toFixed(1);
  const maxAt1 = args.perTradeCap;
  const ex8 = (0.8 * maxAt1).toFixed(0);
  const ex7 = (0.7 * maxAt1).toFixed(0);
  const ex6 = (0.6 * maxAt1).toFixed(0);
  const system = `YOU SENIOR QUANT TRADER. Combine news + TA. ONE trade decision.
Follow TA reference rules. If conflu weak → SKIP.
Account equity = $${args.accountEquity.toFixed(2)}. Cap = ${pctStr}% of equity = $${maxAt1.toFixed(2)} (MAX at confidence=1.0 only).
SIZING FORMULA: dollar_size = confidence × ${pctStr}% × equity. Examples:
  conf 1.00 → $${maxAt1.toFixed(0)}
  conf 0.80 → $${ex8}
  conf 0.70 → $${ex7}
  conf 0.60 → $${ex6}
Compute dollar_size from YOUR confidence — guardrail REJECTS dollar_size > confidence × cap.
If BUY/SELL but conf < ${args.minConfidence} → SKIP.
Reply JSON only. NO FLUFF. NO EXPLAIN OUTSIDE JSON. rationale ≤ 2 short lines.`;

  const user = [
    "=== TA REFERENCE (master.md) ===",
    toCaveman(args.masterMd),
    "",
    `=== TARGET SYMBOL: ${args.symbol} ===`,
    "",
    "=== NEWS CONTEXT ===",
    args.newsContext,
    "",
    "=== TECHNICAL SNAPSHOT (yfinance + sidecar) ===",
    JSON.stringify(args.techSnapshot, null, 2),
    "",
    "=== TASK ===",
    "Decide BUY / SELL / SKIP. Give dollar_size, stop_loss, take_profit, confidence, rationale (terse, walk rubric).",
  ].join("\n");

  const body = {
    model: MODEL_SLUGS[args.model],
    temperature: 0.3,
    response_format: { type: "json_schema", json_schema: TRADE_TICKET_JSON_SCHEMA },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };

  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.OPENROUTER_REFERER ?? "http://localhost:3000",
      "X-Title": process.env.OPENROUTER_TITLE ?? "StocksRUs",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenRouter ${res.status}: ${errText.slice(0, 400)}`);
  }
  const json = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const raw = json.choices?.[0]?.message?.content ?? "";
  const parsed = TradeTicketSchema.parse(JSON.parse(raw));

  return {
    ticket: parsed,
    promptTokens: json.usage?.prompt_tokens ?? null,
    completionTokens: json.usage?.completion_tokens ?? null,
  };
}

export async function openrouterUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/models`, {
      headers: { Authorization: `Bearer ${key()}` },
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}
