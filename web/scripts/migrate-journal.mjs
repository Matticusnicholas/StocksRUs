import mysql from "mysql2/promise";
const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

await conn.query(`
  CREATE TABLE IF NOT EXISTS trade_journal (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    ticket_id BIGINT NOT NULL,
    symbol VARCHAR(16) NOT NULL,
    action VARCHAR(8) NOT NULL,
    entry_thesis TEXT,
    expected_outcome TEXT,
    invalidation TEXT,
    exit_autopsy TEXT,
    thesis_correct BOOLEAN,
    timing_correct BOOLEAN,
    sizing_correct BOOLEAN,
    lesson TEXT,
    lesson_useful BOOLEAN DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at DATETIME DEFAULT NULL,
    INDEX tj_ticket_idx (ticket_id),
    INDEX tj_symbol_idx (symbol),
    INDEX tj_created_idx (created_at)
  )
`);
console.log("+ trade_journal table created/verified");
await conn.end();
