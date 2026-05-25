from fastapi import APIRouter, HTTPException
from services.yf import get_ohlcv
from services.ta import compute_indicators

router = APIRouter()


@router.get("/indicators/{symbol}")
def indicators(symbol: str):
    try:
        df = get_ohlcv(symbol, period="90d", interval="1d")
    except Exception as e:
        raise HTTPException(502, f"yfinance error: {e}")
    return compute_indicators(df)
