// Computes a 0..1 "technical strength" score from a sidecar snapshot.
// Used by the TA-scan cron to decide whether to fire the senior LLM with NO news context.
//
// Designed to be CONSERVATIVE — false positives cost OpenRouter tokens.
// Any ONE strong signal can fire; weak signals stacked don't.

import type { Snapshot } from "./sidecar";

export type TAStrength = {
  score: number;       // 0..1, max across signals
  signals: string[];   // human-readable list of what triggered
  bias: "bull" | "bear" | "neutral";
};

export function computeStrength(snap: Snapshot): TAStrength {
  const ind = snap.indicators;
  const signals: string[] = [];
  let score = 0;
  let bullScore = 0;
  let bearScore = 0;

  // ── 1. High-conviction candlestick pattern on the LAST 2 bars ──
  const recentPatterns = (snap.patterns ?? []).filter(
    (p) => snap.candles.length - p.idx <= 2,
  );
  for (const p of recentPatterns) {
    if (p.strength >= 0.75) {
      signals.push(`${p.name} (${p.bias}, strength ${p.strength})`);
      if (p.bias === "bull") bullScore = Math.max(bullScore, p.strength);
      else bearScore = Math.max(bearScore, p.strength);
      score = Math.max(score, p.strength);
    }
  }

  // ── 2. Volume z-score blowout ──
  if (ind.vol_z != null && Math.abs(ind.vol_z) >= 2) {
    const s = Math.min(Math.abs(ind.vol_z) / 3, 0.95);
    signals.push(`volume z-score ${ind.vol_z.toFixed(2)}σ`);
    score = Math.max(score, s);
    // Volume blowout is bias-confirming, not bias-defining — let pattern/price decide
  }

  // ── 3. RSI extremes ──
  if (ind.rsi14 != null) {
    if (ind.rsi14 >= 75) {
      signals.push(`RSI ${ind.rsi14.toFixed(1)} overbought`);
      bearScore = Math.max(bearScore, 0.65);
      score = Math.max(score, 0.65);
    } else if (ind.rsi14 <= 25) {
      signals.push(`RSI ${ind.rsi14.toFixed(1)} oversold`);
      bullScore = Math.max(bullScore, 0.65);
      score = Math.max(score, 0.65);
    }
  }

  // ── 4. MACD histogram zero-line cross ──
  // (approximation: histogram > 0 and small → recent cross up; < 0 and small → cross down)
  if (ind.macd?.hist != null && ind.macd.line != null && ind.macd.signal != null) {
    const h = ind.macd.hist;
    const absLine = Math.abs(ind.macd.line);
    if (Math.abs(h) > 0 && Math.abs(h) < absLine * 0.15) {
      // Histogram is small relative to MACD line — likely a fresh crossover
      if (h > 0 && ind.macd.line > 0) {
        signals.push(`MACD bullish cross above zero`);
        bullScore = Math.max(bullScore, 0.7);
        score = Math.max(score, 0.7);
      } else if (h < 0 && ind.macd.line < 0) {
        signals.push(`MACD bearish cross below zero`);
        bearScore = Math.max(bearScore, 0.7);
        score = Math.max(score, 0.7);
      }
    }
  }

  // ── 5. EMA stack alignment + price reclaim ──
  if (
    ind.last_close != null &&
    ind.ema20 != null &&
    ind.ema50 != null &&
    ind.ema200 != null
  ) {
    const c = ind.last_close;
    if (c > ind.ema20 && ind.ema20 > ind.ema50 && ind.ema50 > ind.ema200) {
      signals.push(`bullish EMA stack (20>50>200)`);
      bullScore = Math.max(bullScore, 0.55);
    } else if (c < ind.ema20 && ind.ema20 < ind.ema50 && ind.ema50 < ind.ema200) {
      signals.push(`bearish EMA stack (20<50<200)`);
      bearScore = Math.max(bearScore, 0.55);
    }
    // EMA stack alone shouldn't fire the senior — only stacks with another signal
  }

  const bias: TAStrength["bias"] =
    bullScore > bearScore + 0.1
      ? "bull"
      : bearScore > bullScore + 0.1
        ? "bear"
        : "neutral";

  return { score, signals, bias };
}
