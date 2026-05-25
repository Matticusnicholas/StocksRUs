// Add alpaca_stop_order_id + stop_order_kind to trade_tickets so we can track
// which positions have an Alpaca-native protective stop on file.
//
// Run from C:\Users\Test\Documents\apps\StocksRUs\web with:
//   node --env-file=.env.local scripts/migrate-protective-cols.mjs
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

async function colExists(table, col) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, col],
  );
  return rows.length > 0;
}

if (!(await colExists("trade_tickets", "alpaca_stop_order_id"))) {
  await conn.query(`ALTER TABLE trade_tickets ADD COLUMN alpaca_stop_order_id VARCHAR(64) DEFAULT NULL`);
  console.log("+ added trade_tickets.alpaca_stop_order_id");
} else {
  console.log("= trade_tickets.alpaca_stop_order_id already exists");
}

if (!(await colExists("trade_tickets", "stop_order_kind"))) {
  await conn.query(`ALTER TABLE trade_tickets ADD COLUMN stop_order_kind VARCHAR(32) DEFAULT NULL`);
  console.log("+ added trade_tickets.stop_order_kind");
} else {
  console.log("= trade_tickets.stop_order_kind already exists");
}

console.log("Done.");
await conn.end();
