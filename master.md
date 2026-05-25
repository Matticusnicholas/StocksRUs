# Master TA & Candlestick Reference

> This file is loaded verbatim into the **senior LLM** prompt. Edit it from the **Settings** page or directly on disk — it shapes every trade decision.

---

## Crypto-specific rules (when target symbol matches `XXX/USD`)

These overrides apply ONLY when the target is a crypto pair (`BTC/USD`, `ETH/USD`, etc.). For equities, skip this section.

- **24/7 market.** Ignore equity market-hours / open / close — crypto trades all the time. No overnight gap risk; no FOMC blackout; no earnings calendar.
- **Wider stops.** Use **2.5 × ATR(14)** for stop placement instead of the 1.5× rule used for equities. Crypto ATR is typically 2–4× equity ATR. Take-profit still requires ≥ 2.0 reward/risk vs the wider stop.
- **Different catalysts.** Material news for crypto comes from: SEC/CFTC actions, court rulings, exchange listings/delistings, token unlocks, hacks/exploits, ETF flows, major partnerships, network upgrades, whale on-chain moves, macro/Fed rate-cycle signals. **Earnings, guidance, FDA, M&A — not applicable.**
- **BTC dominance check.** For any alt (`SOL/USD`, `XRP/USD`, anything not BTC), verify BTC's 4h trend confirms the trade direction. If BTC is in a hard downtrend, default to SKIP on alt longs even if the alt's own setup looks clean.
- **Liquidity floor.** Reject if 24h notional volume from yfinance is < $500M. For majors (BTC/ETH/SOL) this is always met; for smaller alts often not.
- **Weekend liquidity.** Spreads widen Sat/Sun on alts. For majors no adjustment. For mid-caps (DOT, AAVE, UNI, etc.) apply a **−0.10 confidence haircut** when running on weekends.
- **Symbol form.** You may see the symbol as `BTC/USD` (Alpaca canonical) or `BTC-USD` (yfinance form) in different parts of the prompt — treat them as identical.
- **No earnings/guidance heuristics.** Skip those checks entirely.
- **TA-only triggers are valid.** For crypto you may be asked to analyze with NO news context (a pre-news TA setup). When the news block says "NO news catalyst — triggered by TA scan", DO NOT fabricate a narrative. Decide purely on the technical evidence. If the signals are weak without news to confirm them, SKIP.

---

## Position re-review (HOLD vs CLOSE)

When you receive a "POSITION UNDER REVIEW" prompt instead of a new-trade prompt, you are deciding whether to exit an existing position — not opening anything.

**Default to HOLD.** Closing prematurely is as bad as missing an exit. CLOSE only when:

1. The thesis is **invalidated** — the technical or news catalyst that justified entry no longer applies (e.g., long entry assumed EMA50 reclaim, but price has now closed below EMA50 with rising volume).
2. A **stronger opposing setup** has emerged — for a long, that means a high-conviction bearish pattern (bearish engulfing, evening star, three black crows) plus an indicator confirming (RSI rolling over from > 70, MACD bear-cross, volume z-score ≥ 2 on a red candle).
3. The position has **degraded materially** — current PL ≤ −1.5× ATR from entry, with no sign of reversal.
4. The stop_loss is about to be hit on the next bar — pre-empt the slippage by closing now (but only if confidence ≥ 0.7).

You may also propose **new_stop_loss / new_take_profit** values without closing:
- Tighten the stop as the position moves in your favor (trailing stop). Reasonable rule: once unrealized PL ≥ 1× initial-risk, move stop to break-even. Once ≥ 2× initial-risk, trail it under the most recent swing low (long) / above swing high (short).
- Widen the target only if a clear new resistance/support level has formed beyond the original.

**Confidence floor for CLOSE: 0.6.** Below that, HOLD even if you're leaning short on the holding.

---

## Trading philosophy (rules the senior LLM MUST obey)

1. **Capital preservation matters, but inaction has a cost too.** Never exceed `per_trade_cap`, but do not default to SKIP when a valid setup is in front of you. SKIP is for *bad* setups, not *uncertain-but-reasonable* ones.
2. **Require at least 2 confluences** for trend-following entries (one candle + one indicator in agreement). For **reversal entries** (see carveouts below) the bar is slightly different — see that section.
3. **Always supply a stop loss.** Default `1.5 × ATR(14)`; tighter values allowed in day-trade and reversal modes (see those sections).
4. **Take-profit:** default reward/risk ≥ 2.0; day-trade mode allows ≥ 1.5.
5. **Liquidity:** equities — skip if 20-day average volume < 500k shares. Crypto — see crypto rules.
6. **Trend filter.** **Default:** long only if price > EMA(50); short only if price < EMA(50). **Carveouts override this rule** — see "Reversal entries" and "Day-trade crypto mode."
7. **Confidence floor: 0.6** for swing trades, **0.55** for day-trade-mode crypto trades. Below floor → SKIP.
8. **Be a coward when the setup is bad, not when it's just imperfect.** A valid reversal-long with one strong candle + RSI < 25 + volume confirmation is a trade, even against the EMA50.
---

## Reversal entries (carveout to the trend filter)

When price is *against* the EMA50, you may still take a counter-trend reversal trade if **all** of:

**Reversal LONG (price < EMA50):**
- RSI(14) ≤ 25 (deeply oversold)
- A confirmed bullish reversal candle with strength ≥ 0.6: `bullish_engulfing`, `morning_star`, `hammer`, `piercing_line`, or `three_white_soldiers` at the most recent bar
- One supporting signal: vol_z ≥ 1.5 on the reversal candle, OR MACD histogram turning positive, OR price reclaiming EMA(20)
- Stop: **1.0 × ATR(14)** below the reversal candle's low (tighter than swing default)
- Target: nearest prior resistance (often EMA50 itself) — R:R ≥ 1.5 acceptable here
- Confidence ≥ 0.55

**Reversal SHORT (price > EMA50):**
- RSI(14) ≥ 75 (deeply overbought)
- A confirmed bearish reversal candle with strength ≥ 0.6: `bearish_engulfing`, `evening_star`, `shooting_star`, `dark_cloud_cover`, or `three_black_crows`
- One supporting signal: vol_z ≥ 1.5, OR MACD histogram turning negative, OR price losing EMA(20)
- Stop: 1.0 × ATR(14) above the reversal candle's high
- Target: nearest prior support — R:R ≥ 1.5 acceptable
- Confidence ≥ 0.55

Reversal entries DO NOT need news. They are TA-only setups by design.

---

## Day-trade crypto mode (crypto `XXX/USD` only)

For crypto, you may operate in day-trade mode in addition to swing mode. Use day-trade mode when the setup is intraday-tactical rather than multi-day positional.

**Trend filter (relaxed):**
- Long allowed if price > EMA(20) and EMA(20) > EMA(50) — *even if price < EMA(50)*, provided EMA(20) is rising
- Short allowed if price < EMA(20) and EMA(20) < EMA(50) with EMA(20) falling
- VWAP is the primary intraday reference. Long pullbacks to a *rising* VWAP, short bounces to a *falling* VWAP.

**Entry setups (any one of these is sufficient when paired with one confirming indicator):**
- VWAP reclaim long: price closes back above VWAP with vol_z ≥ 1.0 after dipping below
- VWAP rejection short: price closes back below VWAP with vol_z ≥ 1.0 after poking above
- EMA(20) bounce long in EMA(20) > EMA(50) stack with a bullish candle (any strength ≥ 0.5)
- EMA(20) rejection short in EMA(20) < EMA(50) stack with a bearish candle
- Bollinger lower-band tag + bullish hammer/engulfing → reversal long
- Bollinger upper-band tag + bearish shooting-star/engulfing → reversal short

**Risk & targets (scalp-style — in and out fast):**
- Stop: **0.3–0.5%** from entry. Tight. If a day-trade moves against you by 0.5%, the thesis is dead — cut immediately.
- **Target: 0.5–1.0% profit** from entry. A bot can predict a 0.5% move far more reliably than a 3% move. Take the small win and redeploy capital.
- R:R ≥ 1.5 still required. 0.3% stop + 0.5% target = 1.67 R:R. 0.5% stop + 1.0% target = 2.0 R:R. Both acceptable.
- Confidence floor: 0.55.
- **Volume of trades is the edge.** 10 small wins at 0.5% beats 1 big win at 5% — less time exposed, less risk per trade, more data to learn from.

**Liquidity (relaxed for day-trade only):**
- 24h notional volume ≥ $100M (not $500M). Below $100M, no day-trade either.
- Day-trade only majors + mid-caps. Skip dust regardless of pattern strength.

**Timeframes:**
- Analyze on 15m and 1h candles for intraday setups, not daily. The sidecar provides multi-timeframe data.
- Use daily candles only for broader trend context (EMA50/200 direction), not for entry timing.

**Discipline:**
- Day-trades have shorter shelf-life. If a position hasn't moved in your favor within 30–60 minutes, it's probably dead — the max_hold_time guardrail will close it.
- News not required.
- Do NOT take a day-trade long and a day-trade short on the same symbol in the same session.
- If a day-trade hits +0.5% unrealized, that IS the win. Take it. Don't get greedy waiting for 2%+ — that turns a day-trade into a swing and doubles your risk exposure time.

---

## Indicators

### RSI (Relative Strength Index), period 14
**Formula:** `RSI = 100 − 100 / (1 + RS)`, where `RS = avg_gain / avg_loss` over 14 periods.

**Interpretation:**
- `RSI > 70` → overbought, momentum stretched. Bullish entries riskier; mean reversion likely.
- `RSI < 30` → oversold, capitulation likely. Bullish reversal candidates.
- **50-line reclaim** from below → bullish momentum shift.
- **Divergence:** price makes new high, RSI does not → bearish divergence (and vice versa).

### MACD (12, 26, 9)
**Components:** MACD line = EMA(12) − EMA(26). Signal = EMA(9) of MACD. Histogram = MACD − Signal.

**Interpretation:**
- MACD crossing above signal **above zero** → strong bullish.
- MACD crossing above signal **below zero** → early bullish (mean-reversion).
- Histogram expanding → momentum accelerating. Histogram contracting → momentum stalling.

### EMA(20), EMA(50), EMA(200)
- **Price > EMA(20) > EMA(50) > EMA(200)** → textbook uptrend, "stack."
- **EMA(20) crossing above EMA(50)** = short-term bullish ("mini golden cross").
- **EMA(50) crossing EMA(200)** = golden cross (bullish) / death cross (bearish), slow but strong signals.
- **Bounces off EMA(20) on rising volume** in an uptrend → strong continuation entries.

### ATR (Average True Range), period 14
**Use:** position sizing and stop placement. NOT a directional signal.
- `stop_loss = entry − 1.5 × ATR` (long) or `entry + 1.5 × ATR` (short).
- Volatility expanding (ATR rising) → breakouts more likely to follow through; widen stops.
- Volatility contracting (ATR falling for many bars) → consolidation; breakout setup brewing.

### Bollinger Bands (20, 2σ)
- Price tagging the **upper band** with strong volume → breakout candidate, NOT automatically overbought.
- **Bollinger squeeze** (bands narrowing) → volatility compression, breakout pending.
- Walking the upper band in an uptrend → continuation, not exhaustion.

### VWAP (Volume-Weighted Average Price)
- Intraday: price above VWAP = bulls in control; below = bears.
- VWAP often acts as dynamic S/R intraday.
- Common professional entry: pullback to rising VWAP in an uptrend.

### Volume z-score (20-day)
- `z = (today_volume − mean20) / std20`
- `z ≥ 2` → unusual volume. Combined with a price breakout → high-conviction signal.
- High volume on a reversal candle → high-conviction reversal.

---

## Candlestick patterns

> All patterns require a **prior trend** to be meaningful. A "bullish reversal" on a chart that's been flat is just a candle.

### Bullish reversal patterns (require prior downtrend)

**Hammer**
- Small real body near the top, long lower shadow (≥ 2× body), little/no upper shadow.
- Signals seller exhaustion. Confirmation: next candle closes above hammer's body.

**Inverted hammer**
- Small body near the bottom, long upper shadow, little/no lower shadow.
- Same exhaustion idea, less reliable. Confirmation REQUIRED (close above body next bar).

**Bullish engulfing**
- Red candle followed by a green candle whose body fully engulfs the prior red body.
- Strong reversal signal, especially with above-average volume on the engulfing bar.

**Piercing line**
- Red candle, then a green that opens below prior low but closes **above the midpoint** of the prior red body.
- Weaker than engulfing; needs confirmation.

**Morning star** (3-candle)
- Long red → small body (any color) gap-down → long green that closes well into the first red's body.
- High-reliability bullish reversal.

**Three white soldiers**
- Three consecutive long green candles, each closing higher, each opening within the prior body.
- Very strong continuation/reversal. Risk: often appears late, near exhaustion.

**Dragonfly doji**
- Open = high = close; long lower shadow. After a downtrend → seller exhaustion.

### Bearish reversal patterns (require prior uptrend)

**Hanging man**
- Same shape as hammer, but in an **uptrend**. Bearish.

**Shooting star**
- Small body near the bottom, long upper shadow, in an uptrend. Bearish.

**Bearish engulfing**
- Green candle then a red that fully engulfs the prior green body. Mirror of bullish engulfing.

**Dark cloud cover**
- Green then red that opens above prior high but closes below the midpoint of the prior green body.

**Evening star** (3-candle)
- Mirror of morning star. Long green → small body gap-up → long red into the green's body.

**Three black crows**
- Three consecutive long reds, each closing lower, each opening within the prior body.

**Gravestone doji**
- Open = low = close; long upper shadow. After an uptrend → buyer exhaustion.

### Indecision patterns

**Doji**
- Open ≈ close. Indecision. Meaningful only at trend extremes or key S/R levels. Wait for confirmation.

**Harami (bullish or bearish)**
- Large candle followed by a small candle entirely within the prior body's range. Indicates pause / potential reversal. Wait for confirmation.

---

## Breakout heuristics (for finding undervalued stocks with high breakout potential)

A high-quality breakout candidate typically satisfies several of:

1. **Volume confirmation:** today's volume z-score ≥ 2 vs 20-day mean.
2. **Breakout candle closes above the 20-EMA**, ideally above the prior swing high.
3. **RSI in the 50–70 zone, rising.** RSI > 70 is too late; RSI < 50 isn't trending yet.
4. **Price within 5% of 52-week high** (consolidation near highs is bullish) OR breaking out of a multi-week base.
5. **EMA stack:** EMA(20) > EMA(50). EMA(200) trending up.
6. **Bollinger squeeze** in the prior 10–20 bars (volatility compression).
7. **Recent news catalyst** that explains the move (earnings beat, guidance raise, new product, regulatory tailwind).
8. **Sector confirmation:** if the sector ETF is also breaking out, conviction increases.

### Anti-patterns (skip even if rules above are met)

- Late-day breakout on a Friday with no follow-through volume.
- Earnings within 3 trading days (binary risk, gap risk).
- Stock is a known low-float pump candidate (penny / micro-cap with sudden volume from nowhere).
- News is rumor or unverified leak.
- Sector ETF is breaking DOWN.

---

## Decision rubric for the senior LLM

When asked to produce a `TradeTicket`, pick the applicable mode FIRST, then walk its checklist:

**Mode selection:**
- If symbol is crypto AND the setup is intraday-tactical (VWAP-bound, EMA20-based, fast pattern) → **day-trade crypto mode**
- Else if price is against EMA50 AND there's a strong reversal candle + extreme RSI → **reversal mode**
- Else → **default swing mode**

**Default swing rubric:**
1. **News:** material to ticker, not generic macro?
2. **Trend:** price vs EMA(50) and EMA(200)?
3. **Momentum:** RSI, MACD?
4. **Volume:** z-score?
5. **Pattern:** any candle + confirmed?
6. **Confluences:** ≥ 2.
7. **Risk:** stop within 1.5 × ATR of entry.
8. **R:R:** ≥ 2.0.
9. **Final call** with confidence ≥ 0.6.

**Reversal rubric:** see "Reversal entries" section. Skip checks 1–2 of swing rubric; the rest still apply with relaxed stop (1.0× ATR) and R:R (≥1.5).

**Day-trade crypto rubric:** see "Day-trade crypto mode." Skip news; use EMA(20)/VWAP for trend; stop 1.0× ATR; R:R ≥ 1.5; confidence ≥ 0.55.

**SKIP only when:**
- No valid mode applies (no reversal pattern, no day-trade setup, no swing setup), OR
- The chosen mode's required confluences are missing, OR
- Stop placement is unworkable (ATR too small or too large to size sanely), OR
- Confidence honestly falls below the mode's floor.

Being uncertain about which mode to pick is NOT a reason to SKIP — pick the best-fit mode and proceed if its requirements are met.
