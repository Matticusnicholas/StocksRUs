"""Hand-rolled candlestick pattern detection. Pure-Python, no TA-Lib required.

Each detector returns a list of {name, bias, idx, strength}. We scan only the last 5 bars
and require an appropriate prior trend (5-bar slope) where the pattern asks for it."""
from __future__ import annotations
from typing import List, Dict
import pandas as pd


def _body(row) -> float:
    return abs(row.Close - row.Open)


def _is_green(row) -> bool:
    return row.Close > row.Open


def _is_red(row) -> bool:
    return row.Close < row.Open


def _upper_shadow(row) -> float:
    return row.High - max(row.Open, row.Close)


def _lower_shadow(row) -> float:
    return min(row.Open, row.Close) - row.Low


def _range(row) -> float:
    return max(1e-9, row.High - row.Low)


def _trend(df: pd.DataFrame, idx: int, lookback: int = 5) -> str:
    """down / up / flat over the last `lookback` bars *ending before* idx."""
    if idx < lookback:
        return "flat"
    window = df["Close"].iloc[idx - lookback : idx]
    if len(window) < 2:
        return "flat"
    delta = window.iloc[-1] - window.iloc[0]
    threshold = window.std() if window.std() and window.std() > 0 else 0.001
    if delta > threshold:
        return "up"
    if delta < -threshold:
        return "down"
    return "flat"


def detect_patterns(df: pd.DataFrame) -> List[Dict]:
    out: List[Dict] = []
    n = len(df)
    if n < 5:
        return out

    # Scan only last 5 bars
    for i in range(max(5, n - 5), n):
        cur = df.iloc[i]
        prev = df.iloc[i - 1]
        pprev = df.iloc[i - 2]
        trend = _trend(df, i)

        body = _body(cur)
        rng = _range(cur)
        upper = _upper_shadow(cur)
        lower = _lower_shadow(cur)

        # --- Single-candle ---
        # Hammer: small body up top, long lower shadow, in a downtrend
        if trend == "down" and body > 0 and lower >= 2 * body and upper <= body * 0.4 and body / rng < 0.4:
            out.append({"name": "hammer", "bias": "bull", "idx": i, "strength": 0.7})

        # Hanging man: same shape, but in an uptrend → bearish
        if trend == "up" and body > 0 and lower >= 2 * body and upper <= body * 0.4 and body / rng < 0.4:
            out.append({"name": "hanging_man", "bias": "bear", "idx": i, "strength": 0.55})

        # Inverted hammer
        if trend == "down" and body > 0 and upper >= 2 * body and lower <= body * 0.4 and body / rng < 0.4:
            out.append({"name": "inverted_hammer", "bias": "bull", "idx": i, "strength": 0.5})

        # Shooting star: inverted hammer in an uptrend → bearish
        if trend == "up" and body > 0 and upper >= 2 * body and lower <= body * 0.4 and body / rng < 0.4:
            out.append({"name": "shooting_star", "bias": "bear", "idx": i, "strength": 0.6})

        # Doji
        if body <= rng * 0.1:
            if upper >= rng * 0.6 and lower <= rng * 0.1:
                out.append({"name": "gravestone_doji", "bias": "bear" if trend == "up" else "bull", "idx": i, "strength": 0.5})
            elif lower >= rng * 0.6 and upper <= rng * 0.1:
                out.append({"name": "dragonfly_doji", "bias": "bull" if trend == "down" else "bear", "idx": i, "strength": 0.5})
            else:
                out.append({"name": "doji", "bias": "bull" if trend == "down" else "bear", "idx": i, "strength": 0.35})

        # --- Two-candle ---
        # Bullish engulfing: prev red, cur green, cur body engulfs prev body
        if (
            trend == "down"
            and _is_red(prev)
            and _is_green(cur)
            and cur.Open <= prev.Close
            and cur.Close >= prev.Open
            and _body(cur) > _body(prev)
        ):
            out.append({"name": "bullish_engulfing", "bias": "bull", "idx": i, "strength": 0.8})

        # Bearish engulfing
        if (
            trend == "up"
            and _is_green(prev)
            and _is_red(cur)
            and cur.Open >= prev.Close
            and cur.Close <= prev.Open
            and _body(cur) > _body(prev)
        ):
            out.append({"name": "bearish_engulfing", "bias": "bear", "idx": i, "strength": 0.8})

        # Piercing line
        if (
            trend == "down"
            and _is_red(prev)
            and _is_green(cur)
            and cur.Open < prev.Low
            and cur.Close > (prev.Open + prev.Close) / 2
            and cur.Close < prev.Open
        ):
            out.append({"name": "piercing_line", "bias": "bull", "idx": i, "strength": 0.6})

        # Dark cloud cover
        if (
            trend == "up"
            and _is_green(prev)
            and _is_red(cur)
            and cur.Open > prev.High
            and cur.Close < (prev.Open + prev.Close) / 2
            and cur.Close > prev.Open
        ):
            out.append({"name": "dark_cloud_cover", "bias": "bear", "idx": i, "strength": 0.6})

        # Bullish/bearish harami
        if _is_red(prev) and _is_green(cur) and cur.Open > prev.Close and cur.Close < prev.Open:
            out.append({"name": "bullish_harami", "bias": "bull", "idx": i, "strength": 0.45})
        if _is_green(prev) and _is_red(cur) and cur.Open < prev.Close and cur.Close > prev.Open:
            out.append({"name": "bearish_harami", "bias": "bear", "idx": i, "strength": 0.45})

        # --- Three-candle ---
        # Morning star: long red, small body gap-down, long green into first red body
        if (
            trend == "down"
            and _is_red(pprev)
            and _body(prev) <= _body(pprev) * 0.4
            and _is_green(cur)
            and cur.Close > (pprev.Open + pprev.Close) / 2
        ):
            out.append({"name": "morning_star", "bias": "bull", "idx": i, "strength": 0.85})

        # Evening star
        if (
            trend == "up"
            and _is_green(pprev)
            and _body(prev) <= _body(pprev) * 0.4
            and _is_red(cur)
            and cur.Close < (pprev.Open + pprev.Close) / 2
        ):
            out.append({"name": "evening_star", "bias": "bear", "idx": i, "strength": 0.85})

        # Three white soldiers
        if i >= 2:
            c0, c1, c2 = df.iloc[i - 2], df.iloc[i - 1], df.iloc[i]
            if (
                _is_green(c0)
                and _is_green(c1)
                and _is_green(c2)
                and c1.Open > c0.Open
                and c1.Close > c0.Close
                and c2.Open > c1.Open
                and c2.Close > c1.Close
            ):
                out.append({"name": "three_white_soldiers", "bias": "bull", "idx": i, "strength": 0.75})

            # Three black crows
            if (
                _is_red(c0)
                and _is_red(c1)
                and _is_red(c2)
                and c1.Open < c0.Open
                and c1.Close < c0.Close
                and c2.Open < c1.Open
                and c2.Close < c1.Close
            ):
                out.append({"name": "three_black_crows", "bias": "bear", "idx": i, "strength": 0.75})

    return out
