// Retroactively fix stop_loss and take_profit on all currently-open positions.
// Applies the same sanity rules as the new post-LLM check + day-trade targets (1-3% TP).
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

const key = process.env.ALPACA_KEY_ID;
const sec = process.env.ALPACA_SECRET_KEY;
const base = process.env.ALPACA_BASE_URL ?? "https://paper-api.alpaca.markets";

// Fetch current positions from Alpaca
const res = await fetch(`${base}/v2/positions`, {
  headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": sec },
});
const positions = await res.json();

console.log(`\n=== Fixing stops/targets for ${positions.length} open positions ===\n`);

for (const p of positions) {
  const symbol = p.symbol;
  const normSymbol = symbol.replace(/[/-]/g, "").toUpperCase();
  const entry = Number(p.avg_entry_price);
  const current = Number(p.current_price);
  const isLong = Number(p.qty) > 0;

  // Find matching ticket
  const [tickets] = await conn.query(
    `SELECT tt.id, tt.stop_loss, tt.take_profit, tt.action, tt.confidence
     FROM trade_tickets tt
     JOIN executed_trades et ON et.ticket_id = tt.id
     WHERE REPLACE(REPLACE(et.symbol, '/', ''), '-', '') = ?
       AND et.side = ?
       AND et.status = 'filled'
     ORDER BY et.submitted_at DESC LIMIT 1`,
    [normSymbol, isLong ? "buy" : "sell"],
  );

  if (!tickets.length) {
    console.log(`  ${symbol}: no matching ticket found — skipping`);
    continue;
  }

  const tt = tickets[0];
  const oldSl = tt.stop_loss ? Number(tt.stop_loss) : null;
  const oldTp = tt.take_profit ? Number(tt.take_profit) : null;

  // Day-trade targets: 2% TP, 3% SL from CURRENT price (not entry — we're adjusting live positions)
  let newSl = oldSl;
  let newTp = oldTp;
  let reasons = [];

  if (isLong) {
    // Fix TP: should be above current price, target 2% gain from entry
    if (oldTp == null || oldTp <= entry * 0.95) {
      newTp = entry * 1.02;
      reasons.push(`TP was ${oldTp ?? 'null'} → ${newTp.toFixed(4)} (+2% from entry)`);
    } else if (oldTp > entry * 1.10) {
      // TP too ambitious for day-trade — tighten to 3%
      newTp = entry * 1.03;
      reasons.push(`TP was ${oldTp.toFixed(4)} (${((oldTp - entry) / entry * 100).toFixed(1)}%) → ${newTp.toFixed(4)} (+3% day-trade target)`);
    }

    // Fix SL: should be below entry, max 5% away
    if (oldSl == null || oldSl > current) {
      newSl = entry * 0.97;
      reasons.push(`SL was ${oldSl ?? 'null'} → ${newSl.toFixed(4)} (-3% from entry)`);
    } else if ((entry - oldSl) / entry > 0.15) {
      newSl = entry * 0.95;
      reasons.push(`SL was ${oldSl.toFixed(4)} (${((entry - oldSl) / entry * 100).toFixed(1)}% away) → ${newSl.toFixed(4)} (-5% max)`);
    }
  } else {
    // SHORT positions
    if (oldTp == null || oldTp >= entry * 1.05) {
      newTp = entry * 0.98;
      reasons.push(`TP was ${oldTp ?? 'null'} → ${newTp.toFixed(4)} (-2%)`);
    }
    if (oldSl == null || oldSl < current) {
      newSl = entry * 1.03;
      reasons.push(`SL was ${oldSl ?? 'null'} → ${newSl.toFixed(4)} (+3%)`);
    }
  }

  if (reasons.length === 0) {
    console.log(`  ${symbol}: ticket #${tt.id} — SL=${oldSl} TP=${oldTp} — OK, no changes needed`);
    continue;
  }

  await conn.query(
    `UPDATE trade_tickets SET stop_loss = ?, take_profit = ? WHERE id = ?`,
    [newSl?.toFixed(4) ?? null, newTp?.toFixed(4) ?? null, tt.id],
  );

  console.log(`  ${symbol}: ticket #${tt.id} entry=${entry.toFixed(4)} current=${current.toFixed(4)}`);
  for (const r of reasons) console.log(`    → ${r}`);
}

// Also cancel any lingering stale stop_limit orders on Alpaca
const ordersRes = await fetch(`${base}/v2/orders?status=open`, {
  headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": sec },
});
const orders = await ordersRes.json();
const staleStops = orders.filter(o => o.type === "stop_limit" || o.type === "trailing_stop");
if (staleStops.length) {
  console.log(`\n=== Cancelling ${staleStops.length} stale protective orders ===`);
  for (const o of staleStops) {
    await fetch(`${base}/v2/orders/${o.id}`, {
      method: "DELETE",
      headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": sec },
    });
    console.log(`  cancelled ${o.symbol} ${o.type} ${o.side} qty=${o.qty}`);
  }
}

console.log("\nDone.");
await conn.end();
