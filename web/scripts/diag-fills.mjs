// Show what actually filled and whether stop/target are stored on the ticket
import mysql from "mysql2/promise";
const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

const [rows] = await conn.query(
  `SELECT tt.id AS ticket_id, tt.symbol, tt.action, tt.status, tt.dollar_size, tt.stop_loss, tt.take_profit, tt.confidence, tt.created_at,
          et.alpaca_order_id, et.status AS alpaca_status, et.filled_qty, et.filled_avg_price, et.filled_at, et.notional
   FROM trade_tickets tt
   LEFT JOIN executed_trades et ON et.ticket_id = tt.id
   WHERE tt.status IN ('submitted','filled') OR et.id IS NOT NULL
   ORDER BY tt.created_at DESC LIMIT 20`
);

console.log("\n=== Filled / submitted trades ===");
if (!rows.length) console.log("  (none)");
for (const r of rows) {
  console.log(`\n[ticket ${r.ticket_id}] ${r.symbol} ${r.action} $${r.dollar_size}  conf=${r.confidence}  status=${r.status}`);
  console.log(`  stop_loss: ${r.stop_loss ?? '(none)'}   take_profit: ${r.take_profit ?? '(none)'}`);
  console.log(`  alpaca: order=${r.alpaca_order_id} status=${r.alpaca_status} filled_qty=${r.filled_qty} @ ${r.filled_avg_price ?? '?'}`);
}

console.log("\n=== Open Alpaca positions (from positions_snapshot, most recent) ===");
const [pos] = await conn.query(
  `SELECT symbol, qty, avg_price, market_value, unrealized_pl, snapshot_at FROM positions_snapshot
   WHERE snapshot_at = (SELECT MAX(snapshot_at) FROM positions_snapshot)`
);
if (!pos.length) console.log("  (no snapshot rows)");
for (const p of pos) console.log(`  ${p.symbol} qty=${p.qty} avg=${p.avg_price} mv=${p.market_value} pl=${p.unrealized_pl}`);

await conn.end();
