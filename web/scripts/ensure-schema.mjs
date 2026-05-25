// Replaces the brittle mysql.exe + powershell pipeline in start.bat.
// 1. Connects to DATABASE_URL via mysql2 (same as the app does).
// 2. If tickers_watchlist exists → exit 0, no-op (normal case after first run).
// 3. If missing → reads drizzle/0000_init.sql and applies it statement-by-statement.
//
// Run from C:\Users\Test\Documents\apps\StocksRUs\web with:
//   node --env-file=.env.local scripts/ensure-schema.mjs
import mysql from "mysql2/promise";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SQL_PATH = resolve(__dirname, "..", "drizzle", "0000_init.sql");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[ensure-schema] DATABASE_URL not set");
  process.exit(2);
}

const conn = await mysql.createConnection({ uri: url, multipleStatements: true });
try {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickers_watchlist' LIMIT 1`,
  );
  if (rows.length) {
    console.log("[ok] Schema already in place.");
    process.exit(0);
  }

  console.log("[..] Tables missing. Applying drizzle/0000_init.sql ...");
  let sql;
  try {
    sql = readFileSync(SQL_PATH, "utf8");
  } catch (e) {
    console.error(`[!!] Could not read ${SQL_PATH}:`, e.message);
    process.exit(3);
  }
  // Drizzle uses --> statement-breakpoint markers between statements.
  // mysql2's multipleStatements handles semicolon-separated SQL, so strip the markers.
  const cleaned = sql.replace(/-->\s*statement-breakpoint/g, "");
  await conn.query(cleaned);
  console.log("[ok] Schema applied.");
} catch (e) {
  console.error("[!!] Schema apply failed:", e.message);
  process.exit(1);
} finally {
  await conn.end();
}
