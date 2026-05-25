import "server-only";
import { getSettings } from "./settings";
import { alpaca } from "./alpaca";
import { resolvePerTradeCap } from "./sizing";
import type { TradeTicketAI } from "./openrouter";
import { isCrypto } from "./symbols";

export type GuardrailResult =
  | { ok: true; sized: number }
  | { ok: false; reason: string };

export async function evaluate(ticket: TradeTicketAI): Promise<GuardrailResult> {
  if (ticket.action === "SKIP") return { ok: false, reason: "ai_skip" };

  const s = await getSettings();

  if (s.kill_switch) return { ok: false, reason: "kill_switch_on" };
  if (ticket.confidence < s.min_confidence)
    return { ok: false, reason: `confidence_below_threshold (${ticket.confidence} < ${s.min_confidence})` };
  if (s.allowlist.length && !s.allowlist.includes(ticket.symbol))
    return { ok: false, reason: `symbol_not_in_allowlist (${ticket.symbol})` };
  let maxAt1: number;
  try {
    const r = await resolvePerTradeCap();
    maxAt1 = r.cap;
  } catch (e) {
    return { ok: false, reason: `account_equity_unreachable: ${(e as Error).message}` };
  }
  // Flat sizing — every trade gets the same max regardless of confidence.
  // Data showed confidence-scaled sizing was backwards: high-conf trades lost
  // more, so scaling UP on confidence was amplifying losses.
  let finalSize = ticket.dollar_size;
  if (finalSize > maxAt1) finalSize = maxAt1;
  if (finalSize <= 0) return { ok: false, reason: "dollar_size_zero" };

  // Market hours — crypto is 24/7, only equities respect the equity clock
  if (!isCrypto(ticket.symbol)) {
    try {
      const clock = await alpaca.clock();
      if (!clock.is_open && !s.allow_extended) return { ok: false, reason: "market_closed" };
    } catch (e) {
      return { ok: false, reason: `alpaca_clock_unreachable: ${(e as Error).message}` };
    }
  }

  // Position checks
  try {
    const positions = await alpaca.positions();
    const ticketNorm = ticket.symbol.replace(/[/-]/g, "").toUpperCase();

    // One position per symbol — no stacking / overleveraging
    const alreadyHeld = positions.some(
      (p) => p.symbol.replace(/[/-]/g, "").toUpperCase() === ticketNorm,
    );
    if (alreadyHeld) {
      return { ok: false, reason: `already_positioned (${ticket.symbol})` };
    }

    // Max total positions
    if (positions.length >= s.max_positions) {
      return { ok: false, reason: `max_positions_reached (${positions.length}/${s.max_positions})` };
    }
  } catch (e) {
    return { ok: false, reason: `alpaca_positions_unreachable: ${(e as Error).message}` };
  }

  return { ok: true, sized: finalSize };
}
