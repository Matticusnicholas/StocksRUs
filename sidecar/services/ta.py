from __future__ import annotations
import math
import numpy as np
import pandas as pd


def _safe(v) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    except (TypeError, ValueError):
        return None


def _ema(series: pd.Series, span: int) -> pd.Series:
    return series.ewm(span=span, adjust=False).mean()


def _rsi(close: pd.Series, period: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0).rolling(period).mean()
    loss = (-delta.clip(upper=0)).rolling(period).mean()
    rs = gain / loss.replace(0, np.nan)
    return 100 - 100 / (1 + rs)


def _atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high = df["High"]
    low = df["Low"]
    close = df["Close"]
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            (high - low),
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    return tr.rolling(period).mean()


def compute_indicators(df: pd.DataFrame) -> dict:
    close = df["Close"]
    vol = df["Volume"]

    ema20 = _ema(close, 20)
    ema50 = _ema(close, 50)
    ema200 = _ema(close, 200)
    rsi14 = _rsi(close, 14)
    atr14 = _atr(df, 14)

    macd_fast = _ema(close, 12)
    macd_slow = _ema(close, 26)
    macd_line = macd_fast - macd_slow
    macd_signal = _ema(macd_line, 9)
    macd_hist = macd_line - macd_signal

    vol_mean = vol.rolling(20).mean()
    vol_std = vol.rolling(20).std()
    vol_z = (vol - vol_mean) / vol_std.replace(0, np.nan)

    # VWAP for last 20 sessions (rolling)
    typical = (df["High"] + df["Low"] + df["Close"]) / 3
    pv = typical * vol
    vwap20 = pv.rolling(20).sum() / vol.rolling(20).sum()

    return {
        "last_close": _safe(close.iloc[-1]) if len(close) else None,
        "rsi14": _safe(rsi14.iloc[-1]) if len(rsi14) else None,
        "macd": {
            "line": _safe(macd_line.iloc[-1]) if len(macd_line) else None,
            "signal": _safe(macd_signal.iloc[-1]) if len(macd_signal) else None,
            "hist": _safe(macd_hist.iloc[-1]) if len(macd_hist) else None,
        },
        "ema20": _safe(ema20.iloc[-1]) if len(ema20) else None,
        "ema50": _safe(ema50.iloc[-1]) if len(ema50) else None,
        "ema200": _safe(ema200.iloc[-1]) if len(ema200) else None,
        "atr14": _safe(atr14.iloc[-1]) if len(atr14) else None,
        "vol_z": _safe(vol_z.iloc[-1]) if len(vol_z) else None,
        "vwap": _safe(vwap20.iloc[-1]) if len(vwap20) else None,
    }
