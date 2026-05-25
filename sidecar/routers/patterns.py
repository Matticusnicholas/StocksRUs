from fastapi import APIRouter, HTTPException
from services.yf import get_ohlcv
from services.candles import detect_patterns

router = APIRouter()


@router.get("/patterns/{symbol}")
def patterns(symbol: str):
    try:
        df = get_ohlcv(symbol, period="90d", interval="1d")
    except Exception as e:
        raise HTTPException(502, f"yfinance error: {e}")
    return {"detected": detect_patterns(df)}
