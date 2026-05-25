import "server-only";
import { ollama } from "./ollama";
import {
  TradeTicketSchema,
  ExitReviewSchema,
  type TradeTicketAI,
  type ExitReviewAI,
} from "./openrouter";
import { toCaveman } from "./caveman";
import { loadSkills } from "./journal";

// Local senior: same contract as openrouter.seniorAnalyze / seniorReview, but
// runs against Ollama instead of paying for Grok. Uses Ollama's structured
// output (format=<JSON schema>) so the response is guaranteed schema-valid.

const DEFAULT_MODEL = process.env.OLLAMA_SENIOR_MODEL ?? "qwen3.5-uncensored:latest";

// Ollama format= takes a plain JSON-schema object (not the OpenAI wrapper).
const TRADE_TICKET_SCHEMA = {
  type: "object",
  required: ["action", "symbol", "dollar_size", "stop_loss", "take_profit", "confidence", "rationale"],
  properties: {
    action: { type: "string", enum: ["BUY", "SELL", "SKIP"] },
    symbol: { type: "string" },
    dollar_size: { type: "number" },
    stop_loss: { type: ["number", "null"] },
    take_profit: { type: ["number", "null"] },
    confidence: { type: "number" },
    rationale: { type: "string" },
  },
} as const;

const EXIT_REVIEW_SCHEMA = {
  type: "object",
  required: ["decision", "confidence", "rationale", "new_stop_loss", "new_take_profit"],
  properties: {
    decision: { type: "string", enum: ["HOLD", "CLOSE"] },
    confidence: { type: "number" },
    rationale: { type: "string" },
    new_stop_loss: { type: ["number", "null"] },
    new_take_profit: { type: ["number", "null"] },
  },
} as const;

type OllamaChatResp = {
  message: { content: string };
  prompt_eval_count?: number;
  eval_count?: number;
};

export async function seniorAnalyzeLocal(args: {
  model?: string;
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
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
}> {
  const model = args.model ?? DEFAULT_MODEL;

  const pctStr = (args.perTradePct * 100).toFixed(1);
  const maxAt1 = args.perTradeCap;
  const system = `You are a scalp trader. Account: $${args.accountEquity.toFixed(0)}. You profit from small 0.5–1% moves with tight stops.

ANALYZE THE ACTUAL DATA — cite specific numbers:
1. RSI value — oversold (<35) for BUY, overbought (>65) for SELL?
2. MACD — line vs signal, histogram direction?
3. Price vs EMA20 and EMA50?
4. Candlestick patterns in last 2 bars — name + strength?
5. Volume z-score — above 1.5 = notable?
6. Count factors that support a BUY. If ≥ 2 point bullish → return BUY, not SKIP.

BIAS TOWARD ACTION: SKIP is for when the chart is genuinely dead — no signals at all. If RSI is oversold + any pattern or volume confirmation → that's a BUY with a tight stop, not a SKIP.

rationale: cite the actual values (e.g. "RSI 34.2 + bullish engulfing str 0.8"). NO generic phrases like "too choppy" or "all indicators neutral".

YOUR RULES:
- Follow the TA reference doc (master.md). Those rules kept you alive this long.
- ONE trade decision per analysis: BUY, SELL, or SKIP.
- CRYPTO (any XXX/USD pair): LONG ONLY. Never return SELL on crypto — shorting crypto is not supported by the broker. If the setup looks bearish on crypto, return SKIP and wait for a long entry.
- SECURITIES (stocks/ETFs): BUY or SELL both allowed. You can short equities.
- Max position size: $${maxAt1.toFixed(0)} (${pctStr}% of your account). Size based on how much you'd actually bet.
- If conf < ${args.minConfidence} → SKIP. Protect the capital. There's always another setup.

Your confidence number doesn't matter — the system computes it from the raw data. Just focus on getting the BUY/SELL/SKIP decision right based on the evidence.

SIZING: dollar_size = how much of YOUR $${args.accountEquity.toFixed(0)} you'd actually risk on this. Max $${maxAt1.toFixed(0)}.

Reply JSON only. rationale ≤ 2 lines. Be direct. This is your livelihood.`;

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
    "=== YOUR TRADING JOURNAL (lessons from past trades) ===",
    loadSkills() || "(no lessons yet — this is your first session)",
    "",
    "=== TASK ===",
    "Decide BUY / SELL / SKIP. Give dollar_size, stop_loss, take_profit, confidence, rationale (terse, cite data). Reference any relevant lessons from your journal above.",
  ].join("\n");

  // Retry up to 2 times — some models (Gemma) occasionally ignore the
  // structured-output constraint and output markdown instead of JSON.
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = (await ollama.chat({
      model,
      format: TRADE_TICKET_SCHEMA,
      options: { temperature: 0.3, num_ctx: 16384 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
        ...(attempt > 0
          ? [{ role: "user" as const, content: "RESPOND WITH VALID JSON ONLY. No markdown, no text. Just the JSON object." }]
          : []),
      ],
    })) as OllamaChatResp;

    const raw = resp.message?.content ?? "";
    try {
      const ticket = TradeTicketSchema.parse(JSON.parse(raw));
      return {
        ticket,
        model,
        promptTokens: resp.prompt_eval_count ?? null,
        completionTokens: resp.eval_count ?? null,
      };
    } catch (e) {
      lastErr = e as Error;
      if (attempt === 0) continue;
    }
  }
  throw lastErr!;
}

export async function seniorReviewLocal(args: {
  model?: string;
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
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
}> {
  const model = args.model ?? DEFAULT_MODEL;

  const system = `This is YOUR position. YOUR money on the line. You entered this trade for a reason — is that reason still valid?

You're reviewing an open position. Two choices: HOLD or CLOSE. No new trades here.
- HOLD if the thesis is intact and the setup hasn't degraded. Patience built your account.
- CLOSE if the thesis broke, momentum reversed, or you'd be embarrassed to still hold this tomorrow. Cut fast, no ego.
- You can propose tighter stop_loss / take_profit without closing — trailing the stop protects your gains.

CLOSE needs conf ≥ 0.6. Below that, HOLD — don't panic-sell on a hunch.
Follow master.md rules. Be honest. Reply JSON only. rationale ≤ 2 lines.`;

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

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = (await ollama.chat({
      model,
      format: EXIT_REVIEW_SCHEMA,
      options: { temperature: 0.3, num_ctx: 16384 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
        ...(attempt > 0
          ? [{ role: "user" as const, content: "RESPOND WITH VALID JSON ONLY. No markdown. Just the JSON object." }]
          : []),
      ],
    })) as OllamaChatResp;

    const raw = resp.message?.content ?? "";
    try {
      const review = ExitReviewSchema.parse(JSON.parse(raw));
      return {
        review,
        model,
        promptTokens: resp.prompt_eval_count ?? null,
        completionTokens: resp.eval_count ?? null,
      };
    } catch (e) {
      lastErr = e as Error;
      if (attempt === 0) continue;
    }
  }
  throw lastErr!;
}
