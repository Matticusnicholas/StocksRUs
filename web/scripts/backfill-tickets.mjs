// Create synthetic tickets + executed_trades for open Alpaca positions that
// have no matching ticket in the DB. Sets day-trade targets (2% TP, 3% SL).
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

const key = process.env.ALPACA_KEY_ID;
const sec = process.env.ALPACA_SECRET_KEY;
const base = process.env.ALPACA_BASE_URL ?? "https://paper-api.alpaca.markets";

const res = await fetch(`${base}/v2/positions`, {
  headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": sec },
});
const positions = await res.json();

console.log(`\nChecking ${positions.length} positions for missing tickets...\n`);

let created = 0;
for (const p of positions) {
  const symbol = p.symbol;
  const normSymbol = symbol.replace(/[/-]/g, "").toUpperCase();
  const entry = Number(p.avg_entry_price);
  const qty = Number(p.qty);
  const isLong = qty > 0;
  const side = isLong ? "buy" : "sell";
  const action = isLong ? "BUY" : "SELL";
  const notional = Math.abs(qty * entry);

  // Check if ticket already exists
  const [existing] = await conn.query(
    `SELECT tt.id FROM trade_tickets tt
     JOIN executed_trades et ON et.ticket_id = tt.id
     WHERE REPLACE(REPLACE(et.symbol, '/', ''), '-', '') = ?
       AND et.side = ? AND et.status = 'filled'
     LIMIT 1`,
    [normSymbol, side],
  );

  if (existing.length) {
    console.log(`  ${symbol}: already has ticket #${existing[0].id} — skip`);
    continue;
  }

  // Set day-trade targets
  const sl = isLong ? entry * 0.97 : entry * 1.03;  // 3% stop
  const tp = isLong ? entry * 1.02 : entry * 0.98;  // 2% target

  // Create synthetic senior_analysis row
  const [saResult] = await conn.query(
    `INSERT INTO senior_analyses (symbol, model, rationale, confidence, created_at)
     VALUES (?, 'backfill', 'Synthetic ticket for orphaned position', '0.70', NOW())`,
    [symbol],
  );
  const saId = saResult.insertId;

  // Create trade ticket
  const [ttResult] = await conn.query(
    `INSERT INTO trade_tickets
     (senior_analysis_id, action, symbol, dollar_size, stop_loss, take_profit, confidence, status, stop_order_kind, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '0.70', 'filled', 'cron', NOW())`,
    [saId, action, symbol, notional.toFixed(2), sl.toFixed(4), tp.toFixed(4)],
  );
  const ttId = ttResult.insertId;

  // Create executed_trade entry
  await conn.query(
    `INSERT INTO executed_trades
     (ticket_id, alpaca_order_id, side, symbol, notional, filled_qty, filled_avg_price, filled_at, status, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), 'filled', NOW())`,
    [ttId, `backfill-${symbol}-${Date.now()}`, side, symbol, notional.toFixed(2), Math.abs(qty).toFixed(6), entry.toFixed(4)],
  );

  console.log(`  ${symbol}: created ticket #${ttId} — entry=${entry.toFixed(4)} SL=${sl.toFixed(4)} TP=${tp.toFixed(4)} (${action})`);
  created++;
}

console.log(`\nCreated ${created} synthetic tickets. Done.`);
await conn.end();
