// Diagnose timestamp drift between Node, MariaDB, and stored trade rows.
import mysql from "mysql2/promise";
const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

console.log("\n=== Node clock ===");
console.log("Date.now() as ISO:    ", new Date().toISOString());
console.log("Date.now() as Local:  ", new Date().toString());
console.log("process.env.TZ:       ", process.env.TZ ?? "(unset)");
console.log("Intl resolved TZ:     ", Intl.DateTimeFormat().resolvedOptions().timeZone);

console.log("\n=== MariaDB clock ===");
const [[mNow]] = await conn.query("SELECT NOW() AS now, @@session.time_zone AS tz, @@global.time_zone AS gtz, UTC_TIMESTAMP() AS utc_now");
console.log(mNow);

console.log("\n=== Latest 5 senior_analyses rows ===");
const [recent] = await conn.query("SELECT id, symbol, created_at, model FROM senior_analyses ORDER BY id DESC LIMIT 5");
for (const r of recent) {
  console.log(`  id=${r.id} ${r.symbol}  raw=${r.created_at}  jsParsed=${new Date(r.created_at).toISOString()}  local=${new Date(r.created_at).toString().slice(0, 33)}`);
}

console.log("\n=== Latest 5 trade_tickets rows ===");
const [tt] = await conn.query("SELECT id, symbol, action, status, created_at FROM trade_tickets ORDER BY id DESC LIMIT 5");
for (const r of tt) {
  console.log(`  id=${r.id} ${r.symbol} ${r.action} ${r.status}  raw=${r.created_at}  local=${new Date(r.created_at).toString().slice(0, 33)}`);
}

console.log("\n=== Latest 5 executed_trades rows ===");
const [et] = await conn.query("SELECT id, symbol, side, notional, submitted_at, filled_at, status FROM executed_trades ORDER BY id DESC LIMIT 5");
for (const r of et) {
  console.log(`  id=${r.id} ${r.symbol} ${r.side} $${r.notional} status=${r.status}  submitted=${r.submitted_at}  filled=${r.filled_at}`);
}

await conn.end();
