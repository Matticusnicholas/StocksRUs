import {
  mysqlTable,
  int,
  bigint,
  varchar,
  text,
  decimal,
  datetime,
  boolean,
  json,
  mysqlEnum,
  index,
  uniqueIndex,
  primaryKey,
  char,
  customType,
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

// MariaDB BLOB for nomic-embed-text vectors (~1536 dims × 4 bytes = ~6KB; LONGBLOB to be safe)
const longblob = customType<{ data: Buffer | null; driverData: Buffer | null }>({
  dataType: () => "longblob",
});

export const newsArticles = mysqlTable(
  "news_articles",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    source: varchar("source", { length: 64 }).notNull(),
    url: varchar("url", { length: 1024 }).notNull(),
    headline: varchar("headline", { length: 1024 }).notNull(),
    body: text("body"),
    publishedAt: datetime("published_at").notNull(),
    fetchedAt: datetime("fetched_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    contentHash: char("content_hash", { length: 64 }).notNull(),
    embedding: longblob("embedding"),
    rawJson: json("raw_json"),
  },
  (t) => ({
    urlIdx: uniqueIndex("news_url_idx").on(t.url),
    hashIdx: index("news_hash_idx").on(t.contentHash),
    publishedIdx: index("news_published_idx").on(t.publishedAt),
  }),
);

export const tickersWatchlist = mysqlTable("tickers_watchlist", {
  symbol: varchar("symbol", { length: 16 }).primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  addedAt: datetime("added_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const tickerNewsLinks = mysqlTable(
  "ticker_news_links",
  {
    articleId: bigint("article_id", { mode: "number" }).notNull(),
    symbol: varchar("symbol", { length: 16 }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.articleId, t.symbol] }),
    symbolIdx: index("tnl_symbol_idx").on(t.symbol),
  }),
);

export const juniorAnalyses = mysqlTable(
  "junior_analyses",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    articleId: bigint("article_id", { mode: "number" }).notNull(),
    isDuplicateOf: bigint("is_duplicate_of", { mode: "number" }),
    tickers: json("tickers").$type<string[]>().notNull(),
    movementScore: decimal("movement_score", { precision: 3, scale: 2 }).notNull(),
    reason: text("reason"),
    model: varchar("model", { length: 64 }).notNull(),
    latencyMs: int("latency_ms"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => ({
    articleIdx: uniqueIndex("ja_article_idx").on(t.articleId),
    createdIdx: index("ja_created_idx").on(t.createdAt),
  }),
);

export const seniorAnalyses = mysqlTable(
  "senior_analyses",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    symbol: varchar("symbol", { length: 16 }).notNull(),
    triggerArticleId: bigint("trigger_article_id", { mode: "number" }),
    model: varchar("model", { length: 64 }).notNull(),
    techSnapshot: json("tech_snapshot"),
    promptTokens: int("prompt_tokens"),
    completionTokens: int("completion_tokens"),
    ticket: json("ticket"),
    rationale: text("rationale"),
    confidence: decimal("confidence", { precision: 3, scale: 2 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => ({
    symbolIdx: index("sa_symbol_idx").on(t.symbol),
    createdIdx: index("sa_created_idx").on(t.createdAt),
  }),
);

export const tradeTickets = mysqlTable(
  "trade_tickets",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    seniorAnalysisId: bigint("senior_analysis_id", { mode: "number" }).notNull(),
    action: mysqlEnum("action", ["BUY", "SELL", "SKIP"]).notNull(),
    symbol: varchar("symbol", { length: 16 }).notNull(),
    dollarSize: decimal("dollar_size", { precision: 12, scale: 2 }).notNull().default("0"),
    stopLoss: decimal("stop_loss", { precision: 12, scale: 4 }),
    takeProfit: decimal("take_profit", { precision: 12, scale: 4 }),
    confidence: decimal("confidence", { precision: 3, scale: 2 }),
    status: mysqlEnum("status", ["pending", "submitted", "filled", "rejected", "blocked", "skipped"])
      .notNull()
      .default("pending"),
    blockReason: text("block_reason"),
    alpacaStopOrderId: varchar("alpaca_stop_order_id", { length: 64 }),
    alpacaTpOrderId: varchar("alpaca_tp_order_id", { length: 64 }),
    stopOrderKind: varchar("stop_order_kind", { length: 32 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => ({
    symbolIdx: index("tt_symbol_idx").on(t.symbol),
    statusIdx: index("tt_status_idx").on(t.status),
    createdIdx: index("tt_created_idx").on(t.createdAt),
  }),
);

export const executedTrades = mysqlTable(
  "executed_trades",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    ticketId: bigint("ticket_id", { mode: "number" }).notNull(),
    alpacaOrderId: varchar("alpaca_order_id", { length: 64 }).notNull(),
    side: mysqlEnum("side", ["buy", "sell"]).notNull(),
    symbol: varchar("symbol", { length: 16 }).notNull(),
    notional: decimal("notional", { precision: 12, scale: 2 }),
    filledQty: decimal("filled_qty", { precision: 18, scale: 6 }),
    filledAvgPrice: decimal("filled_avg_price", { precision: 12, scale: 4 }),
    filledAt: datetime("filled_at"),
    status: varchar("status", { length: 32 }).notNull(),
    submittedAt: datetime("submitted_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => ({
    orderIdx: uniqueIndex("et_order_idx").on(t.alpacaOrderId),
    symbolIdx: index("et_symbol_idx").on(t.symbol),
    statusIdx: index("et_status_idx").on(t.status),
  }),
);

export const positionsSnapshot = mysqlTable(
  "positions_snapshot",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    snapshotAt: datetime("snapshot_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    symbol: varchar("symbol", { length: 16 }).notNull(),
    qty: decimal("qty", { precision: 18, scale: 6 }).notNull(),
    avgPrice: decimal("avg_price", { precision: 12, scale: 4 }),
    marketValue: decimal("market_value", { precision: 14, scale: 2 }),
    unrealizedPl: decimal("unrealized_pl", { precision: 14, scale: 2 }),
    equity: decimal("equity", { precision: 14, scale: 2 }),
    cash: decimal("cash", { precision: 14, scale: 2 }),
  },
  (t) => ({
    snapshotIdx: index("ps_snapshot_idx").on(t.snapshotAt),
    symbolIdx: index("ps_symbol_idx").on(t.symbol),
  }),
);

export const settings = mysqlTable("settings", {
  k: varchar("k", { length: 64 }).primaryKey(),
  v: json("v").notNull(),
  updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const auditLog = mysqlTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    ts: datetime("ts").notNull().default(sql`CURRENT_TIMESTAMP`),
    actor: mysqlEnum("actor", ["cron", "junior", "senior", "guardrail", "user", "alpaca", "system"]).notNull(),
    action: varchar("action", { length: 128 }).notNull(),
    payload: json("payload"),
  },
  (t) => ({
    tsIdx: index("al_ts_idx").on(t.ts),
    actorIdx: index("al_actor_idx").on(t.actor),
  }),
);

export const tradeJournal = mysqlTable(
  "trade_journal",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    ticketId: bigint("ticket_id", { mode: "number" }).notNull(),
    symbol: varchar("symbol", { length: 16 }).notNull(),
    action: varchar("action", { length: 8 }).notNull(),
    entryThesis: text("entry_thesis"),
    expectedOutcome: text("expected_outcome"),
    invalidation: text("invalidation"),
    exitAutopsy: text("exit_autopsy"),
    thesisCorrect: boolean("thesis_correct"),
    timingCorrect: boolean("timing_correct"),
    sizingCorrect: boolean("sizing_correct"),
    lesson: text("lesson"),
    lessonUseful: boolean("lesson_useful"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    closedAt: datetime("closed_at"),
  },
  (t) => ({
    ticketIdx: index("tj_ticket_idx").on(t.ticketId),
    symbolIdx: index("tj_symbol_idx").on(t.symbol),
    createdIdx: index("tj_created_idx").on(t.createdAt),
  }),
);

// Type exports for application code
export type NewsArticle = typeof newsArticles.$inferSelect;
export type NewsArticleInsert = typeof newsArticles.$inferInsert;
export type JuniorAnalysis = typeof juniorAnalyses.$inferSelect;
export type SeniorAnalysis = typeof seniorAnalyses.$inferSelect;
export type TradeTicket = typeof tradeTickets.$inferSelect;
export type ExecutedTrade = typeof executedTrades.$inferSelect;
export type Settings = typeof settings.$inferSelect;
