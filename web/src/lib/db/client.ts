import "server-only";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

declare global {
  // eslint-disable-next-line no-var
  var __mysqlPool: mysql.Pool | undefined;
}

const poolUrl = process.env.DATABASE_URL ?? "mysql://stocksrus:YOUR_PASSWORD@localhost:3306/stocksrus";

export const pool =
  global.__mysqlPool ??
  mysql.createPool({
    uri: poolUrl,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    namedPlaceholders: true,
    // Interpret DATETIME values as the Node process's local TZ on both
    // read and write — the source of truth is the user's PC clock, not the
    // MariaDB server (which may run in a container with a different OS TZ).
    timezone: "local",
    dateStrings: false,
  });

if (process.env.NODE_ENV !== "production") global.__mysqlPool = pool;

export const db = drizzle(pool, { schema, mode: "default" });
export { schema };
