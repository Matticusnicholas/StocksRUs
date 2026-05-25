from __future__ import annotations
import time
from typing import Dict, Tuple
import pandas as pd
import yfinance as yf

_CACHE: Dict[Tuple[str, str, str], tuple[float, pd.DataFrame]] = {}
_TTL = 120.0  # 2 minutes


def _normalize(symbol: str) -> str:
    # Alpaca crypto uses BTC/USD; yfinance expects BTC-USD. Equities pass through.
    return symbol.upper().replace("/", "-")


def get_ohlcv(symbol: str, period: str = "90d", interval: str = "1d") -> pd.DataFrame:
    yf_symbol = _normalize(symbol)
    key = (yf_symbol, period, interval)
    now = time.time()
    if key in _CACHE:
        ts, cached = _CACHE[key]
        if now - ts < _TTL:
            return cached
    df = yf.Ticker(yf_symbol).history(period=period, interval=interval, auto_adjust=False)
    if df is None or len(df) == 0:
        raise ValueError(f"no OHLCV for {symbol}")
    df = df.rename(columns=str.capitalize)
    if "Open" not in df.columns:
        raise ValueError(f"unexpected yfinance columns: {list(df.columns)}")
    _CACHE[key] = (now, df)
    return df
