"""StocksRUs Python sidecar: yfinance OHLCV + technical indicators + candlestick patterns.

Stateless. Reads no DB. Called from the Next.js senior pipeline via HTTP."""
from __future__ import annotations

import os
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

from routers import ohlcv, indicators, patterns, health

load_dotenv()

app = FastAPI(title="StocksRUs Sidecar", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(ohlcv.router)
app.include_router(indicators.router)
app.include_router(patterns.router)


@app.get("/snapshot/{symbol}")
def snapshot(symbol: str):
    from services.yf import get_ohlcv
    from services.ta import compute_indicators
    from services.candles import detect_patterns

    df = get_ohlcv(symbol, period="90d", interval="1d")
    return {
        "symbol": symbol.upper(),
        "asof": int(df.index[-1].timestamp()) if len(df) else 0,
        "candles": [
            {
                "t": int(t.timestamp()),
                "o": float(row.Open),
                "h": float(row.High),
                "l": float(row.Low),
                "c": float(row.Close),
                "v": float(row.Volume),
            }
            for t, row in df.iterrows()
        ],
        "indicators": compute_indicators(df),
        "patterns": detect_patterns(df),
    }


if __name__ == "__main__":
    port = int(os.environ.get("SIDECAR_PORT", "8001"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
