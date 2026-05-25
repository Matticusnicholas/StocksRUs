import "server-only";
import { db } from "./db/client";
import { settings } from "./db/schema";
import { eq } from "drizzle-orm";

export type GuardrailSettings = {
  kill_switch: boolean;
  per_trade_pct: number; // fraction of account equity per trade (e.g. 0.05 = 5%)
  max_positions: number;
  min_confidence: number;
  max_confidence: number;
  allowlist: string[];
  senior_threshold: number;
  max_hold_hours: number; // 0 = no limit. Auto-close positions older than this.
  senior_provider: "openrouter" | "ollama";
  senior_model: "grok-4.3" | "grok-4.20";
  ollama_senior_model: string;
  allow_extended: boolean;
  inverse_wsb: boolean;
};

const DEFAULTS: GuardrailSettings = {
  // ARMED by default — open the app, it trades. Toggle to FROZEN in the nav
  // to pause new orders. Exits / hard stops / panic button still fire either way.
  kill_switch: false,
  per_trade_pct: 0.05,
  max_positions: 20,
  min_confidence: 0.70,
  max_confidence: 1.0,
  allowlist: [],
  senior_threshold: 0.7,
  max_hold_hours: 8,
  senior_provider: "ollama",
  senior_model: "grok-4.3",
  ollama_senior_model: "qwen3.5-uncensored:latest",
  allow_extended: false,
  inverse_wsb: true,
};

const VALID_SENIOR_MODELS = new Set<GuardrailSettings["senior_model"]>(["grok-4.3", "grok-4.20"]);
const VALID_SENIOR_PROVIDERS = new Set<GuardrailSettings["senior_provider"]>(["openrouter", "ollama"]);

// MariaDB stores `json` columns as LONGTEXT internally, so mysql2 returns them
// as strings. Parse explicitly so consumers see real arrays/numbers/booleans.
function parseValue(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export async function getSettings(): Promise<GuardrailSettings> {
  const rows = await db.select().from(settings);
  const map: Record<string, unknown> = {};
  for (const r of rows) map[r.k] = parseValue(r.v);
  const merged = { ...DEFAULTS, ...(map as Partial<GuardrailSettings>) };
  if (!VALID_SENIOR_MODELS.has(merged.senior_model)) {
    merged.senior_model = DEFAULTS.senior_model;
  }
  if (!VALID_SENIOR_PROVIDERS.has(merged.senior_provider)) {
    merged.senior_provider = DEFAULTS.senior_provider;
  }
  if (typeof merged.ollama_senior_model !== "string" || !merged.ollama_senior_model) {
    merged.ollama_senior_model = DEFAULTS.ollama_senior_model;
  }
  if (!Array.isArray(merged.allowlist)) merged.allowlist = [];
  return merged;
}

export async function getSetting<K extends keyof GuardrailSettings>(k: K): Promise<GuardrailSettings[K]> {
  const all = await getSettings();
  return all[k];
}

export async function setSetting<K extends keyof GuardrailSettings>(k: K, v: GuardrailSettings[K]) {
  await db
    .insert(settings)
    .values({ k, v: v as unknown as object })
    .onDuplicateKeyUpdate({ set: { v: v as unknown as object, updatedAt: new Date() } });
}

export async function setManySettings(patch: Partial<GuardrailSettings>) {
  for (const [k, v] of Object.entries(patch)) {
    await setSetting(k as keyof GuardrailSettings, v as never);
  }
}
