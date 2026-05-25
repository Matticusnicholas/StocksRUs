import "server-only";
import { isCrypto } from "./symbols";

const BASE = process.env.ALPACA_BASE_URL ?? "https://paper-api.alpaca.markets";

function headers() {
  const key = process.env.ALPACA_KEY_ID;
  const sec = process.env.ALPACA_SECRET_KEY;
  if (!key || !sec) throw new Error("Alpaca credentials not set");
  return {
    "APCA-API-KEY-ID": key,
    "APCA-API-SECRET-KEY": sec,
    "Content-Type": "application/json",
  };
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...headers(), ...(init.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Alpaca ${path} ${res.status}: ${txt.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export type AlpacaClock = {
  timestamp: string;
  is_open: boolean;
  next_open: string;
  next_close: string;
};

export type AlpacaAccount = {
  id: string;
  status: string;
  cash: string;
  equity: string;
  buying_power: string;
  portfolio_value: string;
};

export type AlpacaPosition = {
  symbol: string;
  qty: string;
  avg_entry_price: string;
  market_value: string;
  cost_basis: string;
  unrealized_pl: string;
  unrealized_plpc: string;
  current_price: string;
};

export type AlpacaOrder = {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  type?: string;
  notional?: string;
  qty?: string;
  limit_price?: string | null;
  status: string;
  filled_qty: string;
  filled_avg_price: string | null;
  submitted_at: string;
  filled_at: string | null;
};

export const alpaca = {
  clock: () => call<AlpacaClock>("/v2/clock"),
  account: () => call<AlpacaAccount>("/v2/account"),
  positions: () => call<AlpacaPosition[]>("/v2/positions"),
  order: (id: string) => call<AlpacaOrder>(`/v2/orders/${id}`),
  orders: (params: { status?: string; after?: string; limit?: number } = {}) => {
    const usp = new URLSearchParams();
    if (params.status) usp.set("status", params.status);
    if (params.after) usp.set("after", params.after);
    if (params.limit) usp.set("limit", String(params.limit));
    return call<AlpacaOrder[]>(`/v2/orders?${usp.toString()}`);
  },
  submitNotional: (args: { symbol: string; side: "buy" | "sell"; notional: number; extendedHours?: boolean }) => {
    const crypto = isCrypto(args.symbol);
    return call<AlpacaOrder>("/v2/orders", {
      method: "POST",
      body: JSON.stringify({
        symbol: args.symbol,
        side: args.side,
        type: "market",
        // Crypto is 24/7 — Alpaca requires gtc/ioc; equities use day.
        time_in_force: crypto ? "gtc" : "day",
        notional: args.notional.toFixed(2),
        // extended_hours flag is ignored / invalid for crypto, only set it for equities
        ...(crypto ? {} : { extended_hours: !!args.extendedHours }),
      }),
    });
  },
  // Equity-only: native trailing stop. trail_percent (e.g. 2.5 = 2.5%) or trail_price ($).
  submitTrailingStop: (args: { symbol: string; side: "buy" | "sell"; qty: string; trailPercent?: number; trailPrice?: number }) =>
    call<AlpacaOrder>("/v2/orders", {
      method: "POST",
      body: JSON.stringify({
        symbol: args.symbol,
        side: args.side,
        qty: args.qty,
        type: "trailing_stop",
        time_in_force: "gtc",
        ...(args.trailPercent != null ? { trail_percent: args.trailPercent.toFixed(2) } : {}),
        ...(args.trailPrice != null ? { trail_price: args.trailPrice.toFixed(4) } : {}),
      }),
    }),
  // Best-effort: tries a stop_limit. Alpaca may reject for some crypto pairs.
  submitStopLimit: (args: { symbol: string; side: "buy" | "sell"; qty: string; stopPrice: number; limitPrice: number }) =>
    call<AlpacaOrder>("/v2/orders", {
      method: "POST",
      body: JSON.stringify({
        symbol: args.symbol,
        side: args.side,
        qty: args.qty,
        type: "stop_limit",
        time_in_force: isCrypto(args.symbol) ? "gtc" : "day",
        stop_price: args.stopPrice.toFixed(4),
        limit_price: args.limitPrice.toFixed(4),
      }),
    }),
  submitQty: (args: { symbol: string; side: "buy" | "sell"; qty: string }) =>
    call<AlpacaOrder>("/v2/orders", {
      method: "POST",
      body: JSON.stringify({
        symbol: args.symbol,
        side: args.side,
        qty: args.qty,
        type: "market",
        time_in_force: isCrypto(args.symbol) ? "gtc" : "day",
      }),
    }),
  submitLimit: (args: { symbol: string; side: "buy" | "sell"; qty: string; limitPrice: number }) =>
    call<AlpacaOrder>("/v2/orders", {
      method: "POST",
      body: JSON.stringify({
        symbol: args.symbol,
        side: args.side,
        qty: args.qty,
        type: "limit",
        time_in_force: isCrypto(args.symbol) ? "gtc" : "gtc",
        limit_price: args.limitPrice.toFixed(4),
      }),
    }),
  cancelOrder: async (id: string) => {
    const res = await fetch(`${BASE}/v2/orders/${id}`, { method: "DELETE", headers: headers(), cache: "no-store" });
    return res.ok;
  },
  cancelAllOrders: async () => {
    const res = await fetch(`${BASE}/v2/orders`, { method: "DELETE", headers: headers(), cache: "no-store" });
    return res.ok;
  },
  closePosition: async (symbol: string) => {
    const res = await fetch(`${BASE}/v2/positions/${encodeURIComponent(symbol)}`, { method: "DELETE", headers: headers(), cache: "no-store" });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Alpaca close ${symbol} ${res.status}: ${txt.slice(0, 300)}`);
    }
    return (await res.json()) as AlpacaOrder;
  },
};

export async function alpacaUp(): Promise<boolean> {
  try {
    await alpaca.account();
    return true;
  } catch {
    return false;
  }
}
