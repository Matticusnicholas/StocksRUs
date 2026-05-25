import type { Snapshot } from "./sidecar";

// Compute confidence from raw sidecar data — no LLM involvement.
// The LLM decides direction (BUY/SELL/SKIP). We compute strength
// from the actual indicators. No anchoring, no templates, just math.
//
// Returns 0.50–0.95 based on how many technical factors confirm the direction.

export function computeConfidence(
  snap: Snapshot,
  action: "BUY" | "SELL" | "SKIP",
  hasNewsCatalyst: boolean,
  isEquity: boolean,
): number {
  if (action === "SKIP") return 0;

  const ind = snap.indicators;
  const isBuy = action === "BUY";
  let score = 0;

  // RSI (max +0.15)
  if (ind.rsi14 != null) {
    if (isBuy && ind.rsi14 < 30) score += 0.15;
    else if (isBuy && ind.rsi14 < 40) score += 0.08;
    else if (!isBuy && ind.rsi14 > 70) score += 0.15;
    else if (!isBuy && ind.rsi14 > 60) score += 0.08;
  }

  // MACD (max +0.15)
  if (ind.macd?.line != null && ind.macd.signal != null) {
    const bullCross = ind.macd.line > ind.macd.signal;
    if ((isBuy && bullCross) || (!isBuy && !bullCross)) score += 0.10;
    if (ind.macd.hist != null) {
      const histFavorable = isBuy ? ind.macd.hist > 0 : ind.macd.hist < 0;
      if (histFavorable) score += 0.05;
    }
  }

  // Trend — EMA alignment (max +0.15)
  if (ind.ema20 != null && ind.ema50 != null) {
    if (isBuy) {
      if (ind.last_close > ind.ema20) score += 0.05;
      if (ind.last_close > ind.ema50) score += 0.05;
      if (ind.ema20 > ind.ema50) score += 0.05;
    } else {
      if (ind.last_close < ind.ema20) score += 0.05;
      if (ind.last_close < ind.ema50) score += 0.05;
      if (ind.ema20 < ind.ema50) score += 0.05;
    }
  }

  // Candlestick patterns — recent bars only (max +0.15)
  const recentPatterns = (snap.patterns ?? []).filter(
    (p) => snap.candles.length - p.idx <= 2,
  );
  for (const p of recentPatterns) {
    const confirms = (isBuy && p.bias === "bull") || (!isBuy && p.bias === "bear");
    if (confirms) {
      score += Math.min(0.15, p.strength * 0.15);
      break; // count best pattern only
    }
  }

  // Volume (max +0.10)
  if (ind.vol_z != null) {
    if (ind.vol_z >= 2.0) score += 0.10;
    else if (ind.vol_z >= 1.5) score += 0.07;
    else if (ind.vol_z >= 1.0) score += 0.03;
  }

  // News catalyst (max +0.15 for equities, +0.05 for crypto)
  if (hasNewsCatalyst) {
    score += isEquity ? 0.15 : 0.05;
  }

  // Base confidence + signals. Range: 0.50 (bare minimum) to ~0.95 (everything aligned)
  return Math.min(0.95, Math.max(0.50, 0.50 + score));
}
