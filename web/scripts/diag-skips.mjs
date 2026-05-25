// One-off diagnostic: why did Grok skip / why did trades get blocked recently?
// Run from C:\Users\Test\Documents\apps\StocksRUs\web with:
//   node --env-file=.env.local scripts/diag-skips.mjs
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

const SINCE_HOURS = 48;
const since = new Date(Date.now() - SINCE_HOURS * 3600 * 1000);

function fmt(d) {
  return new Date(d).toISOString().replace("T", " ").slice(0, 19);
}

// 1) Grok-decided SKIPs: action='SKIP' in trade_tickets, joined to senior_analyses for rationale
const [groksSkips] = await conn.query(
  `SELECT tt.id AS ticket_id, tt.symbol, tt.confidence, tt.created_at,
          sa.id AS sa_id, sa.rationale, sa.model,
          sa.prompt_tokens, sa.completion_tokens
   FROM trade_tickets tt
   JOIN senior_analyses sa ON sa.id = tt.senior_analysis_id
   WHERE tt.action = 'SKIP' AND tt.created_at >= ?
   ORDER BY tt.created_at DESC
   LIMIT 30`,
  [since],
);

// 2) Guardrail blocks: action in (BUY,SELL) but status='blocked'
const [blocks] = await conn.query(
  `SELECT tt.id AS ticket_id, tt.symbol, tt.action, tt.confidence,
          tt.dollar_size, tt.status, tt.block_reason, tt.created_at,
          sa.rationale
   FROM trade_tickets tt
   LEFT JOIN senior_analyses sa ON sa.id = tt.senior_analysis_id
   WHERE tt.status = 'blocked' AND tt.created_at >= ?
   ORDER BY tt.created_at DESC
   LIMIT 30`,
  [since],
);

// 3) Aggregate counts (last 48h)
const [counts] = await conn.query(
  `SELECT action, status, COUNT(*) AS n
   FROM trade_tickets
   WHERE created_at >= ?
   GROUP BY action, status
   ORDER BY n DESC`,
  [since],
);

// 4) Junior triggers that should have hit senior but were throttled / never ran
const [seniorRecent] = await conn.query(
  `SELECT COUNT(*) AS n FROM senior_analyses WHERE created_at >= ?`,
  [since],
);

console.log(`\n=== Trade ticket summary (last ${SINCE_HOURS}h) ===`);
console.table(counts);
console.log(`senior_analyses rows in window: ${seniorRecent[0].n}`);

console.log(`\n=== Grok-decided SKIPs (action='SKIP') ===`);
if (!groksSkips.length) console.log("  (none)");
for (const r of groksSkips) {
  console.log(`\n[${fmt(r.created_at)}] ${r.symbol}  conf=${r.confidence}  model=${r.model}  tokens=${r.prompt_tokens}/${r.completion_tokens}`);
  console.log(`  rationale: ${(r.rationale ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
}

console.log(`\n\n=== Guardrail-blocked tickets (Grok said BUY/SELL, blocked downstream) ===`);
if (!blocks.length) console.log("  (none)");
for (const r of blocks) {
  console.log(`\n[${fmt(r.created_at)}] ${r.symbol}  ${r.action}  conf=${r.confidence}  $${r.dollar_size}`);
  console.log(`  block_reason: ${r.block_reason ?? "(null)"}`);
  if (r.rationale) console.log(`  grok-rationale: ${r.rationale.replace(/\s+/g, " ").slice(0, 300)}`);
}

// 5) Block-reason frequency
if (blocks.length) {
  const reasonCounts = {};
  for (const r of blocks) {
    const key = (r.block_reason ?? "(null)").split(" ")[0];
    reasonCounts[key] = (reasonCounts[key] ?? 0) + 1;
  }
  console.log(`\n=== Block reasons (frequency) ===`);
  console.table(reasonCounts);
}

await conn.end();
