CREATE TABLE `audit_log` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`ts` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`actor` enum('cron','junior','senior','guardrail','user','alpaca','system') NOT NULL,
	`action` varchar(128) NOT NULL,
	`payload` json,
	CONSTRAINT `audit_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `executed_trades` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`ticket_id` bigint NOT NULL,
	`alpaca_order_id` varchar(64) NOT NULL,
	`side` enum('buy','sell') NOT NULL,
	`symbol` varchar(16) NOT NULL,
	`notional` decimal(12,2),
	`filled_qty` decimal(18,6),
	`filled_avg_price` decimal(12,4),
	`filled_at` datetime,
	`status` varchar(32) NOT NULL,
	`submitted_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `executed_trades_id` PRIMARY KEY(`id`),
	CONSTRAINT `et_order_idx` UNIQUE(`alpaca_order_id`)
);
--> statement-breakpoint
CREATE TABLE `junior_analyses` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`article_id` bigint NOT NULL,
	`is_duplicate_of` bigint,
	`tickers` json NOT NULL,
	`movement_score` decimal(3,2) NOT NULL,
	`reason` text,
	`model` varchar(64) NOT NULL,
	`latency_ms` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `junior_analyses_id` PRIMARY KEY(`id`),
	CONSTRAINT `ja_article_idx` UNIQUE(`article_id`)
);
--> statement-breakpoint
CREATE TABLE `news_articles` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`source` varchar(64) NOT NULL,
	`url` varchar(1024) NOT NULL,
	`headline` varchar(1024) NOT NULL,
	`body` text,
	`published_at` datetime NOT NULL,
	`fetched_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`content_hash` char(64) NOT NULL,
	`embedding` longblob,
	`raw_json` json,
	CONSTRAINT `news_articles_id` PRIMARY KEY(`id`),
	CONSTRAINT `news_url_idx` UNIQUE(`url`)
);
--> statement-breakpoint
CREATE TABLE `positions_snapshot` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`snapshot_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`symbol` varchar(16) NOT NULL,
	`qty` decimal(18,6) NOT NULL,
	`avg_price` decimal(12,4),
	`market_value` decimal(14,2),
	`unrealized_pl` decimal(14,2),
	`equity` decimal(14,2),
	`cash` decimal(14,2),
	CONSTRAINT `positions_snapshot_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `senior_analyses` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`symbol` varchar(16) NOT NULL,
	`trigger_article_id` bigint,
	`model` enum('grok-4.3','grok-4.20') NOT NULL,
	`tech_snapshot` json,
	`prompt_tokens` int,
	`completion_tokens` int,
	`ticket` json,
	`rationale` text,
	`confidence` decimal(3,2),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `senior_analyses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`k` varchar(64) NOT NULL,
	`v` json NOT NULL,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `settings_k` PRIMARY KEY(`k`)
);
--> statement-breakpoint
CREATE TABLE `ticker_news_links` (
	`article_id` bigint NOT NULL,
	`symbol` varchar(16) NOT NULL,
	CONSTRAINT `ticker_news_links_article_id_symbol_pk` PRIMARY KEY(`article_id`,`symbol`)
);
--> statement-breakpoint
CREATE TABLE `tickers_watchlist` (
	`symbol` varchar(16) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`added_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `tickers_watchlist_symbol` PRIMARY KEY(`symbol`)
);
--> statement-breakpoint
CREATE TABLE `trade_tickets` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`senior_analysis_id` bigint NOT NULL,
	`action` enum('BUY','SELL','SKIP') NOT NULL,
	`symbol` varchar(16) NOT NULL,
	`dollar_size` decimal(12,2) NOT NULL DEFAULT '0',
	`stop_loss` decimal(12,4),
	`take_profit` decimal(12,4),
	`confidence` decimal(3,2),
	`status` enum('pending','submitted','filled','rejected','blocked','skipped') NOT NULL DEFAULT 'pending',
	`block_reason` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `trade_tickets_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `al_ts_idx` ON `audit_log` (`ts`);--> statement-breakpoint
CREATE INDEX `al_actor_idx` ON `audit_log` (`actor`);--> statement-breakpoint
CREATE INDEX `et_symbol_idx` ON `executed_trades` (`symbol`);--> statement-breakpoint
CREATE INDEX `et_status_idx` ON `executed_trades` (`status`);--> statement-breakpoint
CREATE INDEX `ja_created_idx` ON `junior_analyses` (`created_at`);--> statement-breakpoint
CREATE INDEX `news_hash_idx` ON `news_articles` (`content_hash`);--> statement-breakpoint
CREATE INDEX `news_published_idx` ON `news_articles` (`published_at`);--> statement-breakpoint
CREATE INDEX `ps_snapshot_idx` ON `positions_snapshot` (`snapshot_at`);--> statement-breakpoint
CREATE INDEX `ps_symbol_idx` ON `positions_snapshot` (`symbol`);--> statement-breakpoint
CREATE INDEX `sa_symbol_idx` ON `senior_analyses` (`symbol`);--> statement-breakpoint
CREATE INDEX `sa_created_idx` ON `senior_analyses` (`created_at`);--> statement-breakpoint
CREATE INDEX `tnl_symbol_idx` ON `ticker_news_links` (`symbol`);--> statement-breakpoint
CREATE INDEX `tt_symbol_idx` ON `trade_tickets` (`symbol`);--> statement-breakpoint
CREATE INDEX `tt_status_idx` ON `trade_tickets` (`status`);--> statement-breakpoint
CREATE INDEX `tt_created_idx` ON `trade_tickets` (`created_at`);