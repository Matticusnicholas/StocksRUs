import "server-only";
import { toYahoo } from "./symbols";

const BASE = process.env.SIDECAR_URL ?? "http://localhost:8001";

// Sidecar expects yfinance-form symbols (BTC-USD, not BTC/USD).
// Slashes break FastAPI path matching even when URL-encoded.
function pathSym(symbol: string): string {
  return encodeURIComponent(toYahoo(symbol));
}

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Indicators = {
  last_close: number;
  rsi14: number | null;
  macd: { line: number | null; signal: number | null; hist: number | null };
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  atr14: number | null;
  vol_z: number | null;
  vwap: number | null;
};
export type PatternHit = { name: string; bias: "bull" | "bear"; idx: number; strength: number };
export type Snapshot = {
  symbol: string;
  asof: number;
  candles: Candle[];
  indicators: Indicators;
  patterns: PatternHit[];
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Sidecar ${path} ${res.status}`);
  return (await res.json()) as T;
}

export const sidecar = {
  health: () => get<{ ok: boolean }>("/health"),
  ohlcv: (symbol: string, period = "90d", interval = "1d") =>
    get<{ candles: Candle[] }>(`/ohlcv/${pathSym(symbol)}?period=${period}&interval=${interval}`),
  indicators: (symbol: string) => get<Indicators>(`/indicators/${pathSym(symbol)}`),
  patterns: (symbol: string) => get<{ detected: PatternHit[] }>(`/patterns/${pathSym(symbol)}`),
  snapshot: (symbol: string) => get<Snapshot>(`/snapshot/${pathSym(symbol)}`),
};

export async function sidecarUp(): Promise<boolean> {
  try {
    const r = await sidecar.health();
    return !!r.ok;
  } catch {
    return false;
  }
}
