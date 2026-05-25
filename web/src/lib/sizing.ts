import "server-only";
import { alpaca } from "./alpaca";
import { getSettings } from "./settings";

// Resolves the effective per-trade dollar cap from the current Alpaca account
// equity and the configured per_trade_pct. Used by the senior router (to put
// the number in the prompt) and by guardrails (to enforce).
//
// Returns both the dollar cap and the underlying equity so callers can pass
// context to the LLM (e.g. "$Y max, which is 5% of $X account").
// 0.99 haircut: if the user sets 5%, effective is 4.95%. Absorbs latency between
// the balance check and the Alpaca order actually filling (price can move, fees
// can tick, concurrent trades can settle). Small enough to not matter strategically,
// big enough to prevent "insufficient equity" rejects from Alpaca.
const LATENCY_HAIRCUT = 0.99;

export async function resolvePerTradeCap(): Promise<{
  cap: number;
  equity: number;
  cash: number;
  pct: number;
}> {
  const s = await getSettings();
  const acct = await alpaca.account();
  const equity = Number(acct.equity);
  const cash = Number(acct.cash);
  if (!Number.isFinite(equity) || equity <= 0) {
    throw new Error(`alpaca account equity invalid: ${acct.equity}`);
  }
  const pct = s.per_trade_pct * LATENCY_HAIRCUT;
  // Cap is the LESSER of: pct × equity OR available cash.
  // Can't trade with money that's already deployed in other positions.
  const pctCap = equity * pct;
  const cap = Math.min(pctCap, Math.max(0, cash));
  return { cap, equity, cash, pct };
}
