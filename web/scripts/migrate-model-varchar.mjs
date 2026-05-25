// One-off migration: widen senior_analyses.model from ENUM('grok-4.3','grok-4.20') to VARCHAR(64)
// so we can record Ollama model names alongside Grok ones.
// Run from C:\Users\Test\Documents\apps\StocksRUs\web with:
//   node --env-file=.env.local scripts/migrate-model-varchar.mjs
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";
const conn = await mysql.createConnection(url);

const [before] = await conn.query(
  `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'senior_analyses' AND COLUMN_NAME = 'model'`,
);
console.log("Before:", before[0]?.COLUMN_TYPE);

await conn.query(`ALTER TABLE senior_analyses MODIFY COLUMN model VARCHAR(64) NOT NULL`);

const [after] = await conn.query(
  `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'senior_analyses' AND COLUMN_NAME = 'model'`,
);
console.log("After: ", after[0]?.COLUMN_TYPE);
console.log("Done.");

await conn.end();
