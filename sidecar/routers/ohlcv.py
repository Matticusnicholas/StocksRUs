from fastapi import APIRouter, HTTPException
from services.yf import get_ohlcv

router = APIRouter()


@router.get("/ohlcv/{symbol}")
def ohlcv(symbol: str, period: str = "90d", interval: str = "1d"):
    try:
        df = get_ohlcv(symbol, period=period, interval=interval)
    except Exception as e:
        raise HTTPException(502, f"yfinance error: {e}")
    return {
        "symbol": symbol.upper(),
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
    }
