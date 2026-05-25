import mysql from "mysql2/promise";
const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);
const [rows] = await conn.query(
  `SELECT 1 FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trade_tickets' AND COLUMN_NAME = 'alpaca_tp_order_id'`,
);
if (!rows.length) {
  await conn.query(`ALTER TABLE trade_tickets ADD COLUMN alpaca_tp_order_id VARCHAR(64) DEFAULT NULL`);
  console.log("+ added trade_tickets.alpaca_tp_order_id");
} else {
  console.log("= already exists");
}
console.log("Done.");
await conn.end();
