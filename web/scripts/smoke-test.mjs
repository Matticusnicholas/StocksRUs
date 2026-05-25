// Regression smoke-test for StocksRUs. Hits every endpoint that matters,
// reports green/red, and exits non-zero if anything is broken. Designed to
// be safe against a running app — only mutates via POST endpoints that are
// idempotent (cron triggers, panic-close).
//
// Run from C:\Users\Test\Documents\apps\StocksRUs\web with:
//   node --env-file=.env.local scripts/smoke-test.mjs [--loop]
//
// --loop: re-run continuously every 10s. Ctrl+C to stop.

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const loop = process.argv.includes("--loop");

const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

async function check(name, fn) {
  const t0 = Date.now();
  try {
    const result = await fn();
    const ms = Date.now() - t0;
    console.log(`${GREEN}✓${RESET} ${name.padEnd(40)} ${DIM}${ms}ms${RESET} ${result ? `${DIM}${result}${RESET}` : ""}`);
    return true;
  } catch (e) {
    const ms = Date.now() - t0;
    console.log(`${RED}✗${RESET} ${name.padEnd(40)} ${DIM}${ms}ms${RESET} ${RED}${e.message}${RESET}`);
    return false;
  }
}

async function getJson(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { Accept: "application/json", ...(opts.headers ?? {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    const body = await res.text();
    throw new Error(`Expected JSON, got ${ct} (status ${res.status}). First 80 chars: ${body.slice(0, 80)}`);
  }
  return res.json();
}

async function postJson(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}, expected JSON, got ${ct}. ${text.slice(0, 80)}`);
  }
  const json = await res.json();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

async function runOnce() {
  console.log(`\n${YELLOW}=== smoke-test @ ${new Date().toLocaleTimeString()} → ${BASE} ===${RESET}`);
  const results = [];

  // === Health & basic connectivity ===
  results.push(await check("GET /api/health", async () => {
    const j = await getJson("/api/health");
    if (!j.ok) throw new Error(`ok=false, services=${JSON.stringify(j.services)}`);
    const down = Object.entries(j.services).filter(([, v]) => !v).map(([k]) => k);
    return down.length ? `services down: ${down.join(",")}` : "all services up";
  }));

  // === Settings round-trip ===
  results.push(await check("GET /api/settings", async () => {
    const j = await getJson("/api/settings");
    if (!j.settings) throw new Error("no settings in response");
    const s = j.settings;
    if (typeof s.per_trade_pct !== "number") throw new Error(`per_trade_pct missing or wrong type: ${s.per_trade_pct}`);
    if (typeof s.senior_provider !== "string") throw new Error(`senior_provider missing: ${s.senior_provider}`);
    return `provider=${s.senior_provider} model=${s.ollama_senior_model ?? s.senior_model} pct=${s.per_trade_pct} kill=${s.kill_switch}`;
  }));

  // === Trades list ===
  results.push(await check("GET /api/trades", async () => {
    const j = await getJson("/api/trades?limit=5");
    if (!Array.isArray(j.trades)) throw new Error("trades not an array");
    return `${j.trades.length} trades`;
  }));

  // === Equity history ===
  results.push(await check("GET /api/equity", async () => {
    const j = await getJson("/api/equity");
    return `${Array.isArray(j.points) ? j.points.length + " points" : "ok"}`;
  }));

  // === News list ===
  results.push(await check("GET /api/news", async () => {
    const j = await getJson("/api/news?limit=5");
    return `${Array.isArray(j.articles ?? j.news) ? "ok" : "shape unexpected"}`;
  }));

  // === Alpaca positions passthrough ===
  results.push(await check("GET /api/alpaca/positions", async () => {
    const j = await getJson("/api/alpaca/positions");
    return Array.isArray(j) ? `${j.length} positions` : `${Object.keys(j).length} keys`;
  }));

  // === Cron triggers (idempotent / safe to hit) ===
  results.push(await check("POST /api/cron/reconcile-orders", async () => {
    const j = await postJson("/api/cron/reconcile-orders");
    return `open=${j.open} reconciled=${j.reconciled} stopsHit=${j.stopsHit ?? 0}`;
  }));

  results.push(await check("POST /api/cron/hard-stops", async () => {
    const j = await postJson("/api/cron/hard-stops");
    return `positions=${j.positions} exits=${j.exits}`;
  }));

  results.push(await check("POST /api/cron/ta-scan", async () => {
    const j = await postJson("/api/cron/ta-scan");
    return `scanned=${j.scanned} fired=${j.fired}`;
  }));

  // === Schema sanity: new protective-stop columns ===
  results.push(await check("DB schema: protective-stop columns", async () => {
    const mysql = (await import("mysql2/promise")).default;
    const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
    const conn = await mysql.createConnection(url);
    try {
      const [cols] = await conn.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trade_tickets'
         AND COLUMN_NAME IN ('alpaca_stop_order_id','stop_order_kind')`,
      );
      if (cols.length !== 2) throw new Error(`expected 2 cols, got ${cols.length} (${cols.map(c => c.COLUMN_NAME).join(",")})`);
      return "both columns present";
    } finally {
      await conn.end();
    }
  }));

  // === DB schema: model column widened ===
  results.push(await check("DB schema: senior_analyses.model is varchar", async () => {
    const mysql = (await import("mysql2/promise")).default;
    const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
    const conn = await mysql.createConnection(url);
    try {
      const [rows] = await conn.query(
        `SELECT DATA_TYPE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'senior_analyses' AND COLUMN_NAME = 'model'`,
      );
      if (rows[0]?.DATA_TYPE !== "varchar") throw new Error(`expected varchar, got ${rows[0]?.DATA_TYPE}`);
      return "varchar";
    } finally {
      await conn.end();
    }
  }));

  // === Summary ===
  const passed = results.filter(Boolean).length;
  const failed = results.length - passed;
  const banner = failed === 0
    ? `${GREEN}=== ALL ${passed}/${results.length} CHECKS PASSED ===${RESET}`
    : `${RED}=== ${failed} FAILED / ${passed} PASSED ===${RESET}`;
  console.log(`\n${banner}`);
  return failed === 0;
}

if (loop) {
  console.log(`Looping every 10s. Ctrl+C to stop.`);
  while (true) {
    await runOnce();
    await new Promise((r) => setTimeout(r, 10_000));
  }
} else {
  const ok = await runOnce();
  process.exit(ok ? 0 : 1);
}
