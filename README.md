# StocksRUs

**Autonomous AI paper-trading bot** that runs locally on Windows. Uses a local LLM (via Ollama) for trade decisions, real-time technical analysis, and Alpaca for paper-trade execution. Features a self-learning trading journal, inverse-WSB mode, and a WallStreetBets-themed dashboard.

Built in one overnight session with Claude Code (Opus 4.7).

---

## What It Does

1. **Polls financial news** via RSS feeds (Yahoo Finance, CNBC, MarketWatch, Benzinga, Reuters) every 2 minutes
2. **Scrapes r/wallstreetbets** every 10 minutes and **reverses their sentiment** (Inverse WSB Mode)
3. **Scans 160+ tickers** with technical analysis every 5 minutes (crypto during off-hours, equities during market hours)
4. **Local LLM decides** BUY / SELL / SKIP based on RSI, MACD, EMA, candlestick patterns, volume, and news
5. **Auto-executes paper trades** on Alpaca with limit orders, tight stops, and take-profit targets
6. **Self-learning journal** — logs thesis at entry, reviews at exit, builds a skills file the bot reads before every trade
7. **Dashboard** shows equity curve (vs BTC/SPY benchmarks), confidence-vs-P&L scatter plot, trade log, and live positions

## Architecture

```
                    RSS Feeds ──┐
                                ├── Junior LLM (ticker extraction) ──┐
       r/wallstreetbets ────────┘                                    │
                                                                     ▼
       TA Scanner (5min) ──────────────────────────────► Senior LLM (trade decision)
       (RSI, MACD, EMA,                                      │
        patterns, volume)                                     ▼
                                                        Guardrails
                                                   (sizing, confidence,
                                                    position limits, etc.)
                                                          │
                                                          ▼
                                                    Alpaca Paper API
                                                   (limit orders only)
                                                          │
                                              ┌───────────┼───────────┐
                                              ▼           ▼           ▼
                                         Hard Stops   Take Profit   Journal
                                         (15s cron)  (limit sell)  (thesis +
                                                                    autopsy +
                                                                    lessons)
```

## Requirements

- **Windows 10/11**
- **Node.js 20+**
- **Python 3.10+** (for the yfinance sidecar)
- **MariaDB 10.6+** (or MySQL 8+)
- **Ollama** — [ollama.com/download](https://ollama.com/download)
- **GPU with 8+ GB VRAM** — runs Qwen3 8B (5.2 GB) or Gemma4 e4b (9.6 GB). 16+ GB VRAM recommended for larger models.
- **Alpaca account** — free paper-trading account at [alpaca.markets](https://alpaca.markets)

## Quick Start

### 1. Clone & install

```bash
git clone https://github.com/Matticusnicholas/StocksRUs.git
cd StocksRUs
```

### 2. Set up the database

```sql
-- In MariaDB/MySQL:
CREATE DATABASE stocksrus;
CREATE USER 'stocksrus'@'localhost' IDENTIFIED BY 'your_password_here';
GRANT ALL ON stocksrus.* TO 'stocksrus'@'localhost';
```

### 3. Configure environment

Copy the example env files and fill in your keys:

```bash
cp .env.example web/.env.local
cp sidecar/.env.example sidecar/.env
```

Edit `web/.env.local`:
```env
DATABASE_URL=mysql://stocksrus:your_password_here@localhost:3306/stocksrus

# Get these from https://app.alpaca.markets/paper/dashboard/overview
ALPACA_KEY_ID=your_alpaca_key
ALPACA_SECRET_KEY=your_alpaca_secret

# Optional: OpenRouter key if you want to use Grok instead of local LLM
# OPENROUTER_API_KEY=sk-or-...

# Local LLM models (pulled automatically on first start)
OLLAMA_JUNIOR_MODEL=gemma4:e2b
OLLAMA_SENIOR_MODEL=qwen3:8b
```

### 4. Run setup

```bash
setup.bat
```

This installs Node dependencies, Python dependencies, and pulls Ollama models.

### 5. Start trading

```bash
start.bat
```

Opens the dashboard at **http://localhost:3000**. The bot starts analyzing and trading automatically.

## Features

### Trading Engine
- **Scalp strategy** — 0.5% stops, 0.7% take-profit targets, high-frequency small wins
- **Confidence computed from raw data** — RSI, MACD, EMA, patterns, volume, news scored independently. No LLM anchoring.
- **Limit-only exits** — never market sells. 5-minute chase repricing for unfilled exits.
- **One position per symbol** — no overleveraging
- **Per-trade sizing** — 4.95% of equity max (configurable)
- **Market-hours split** — equities during market hours, crypto during off-hours. Full GPU throughput for each.

### Risk Management
- **Hard stops every 15 seconds** — deterministic price check, no LLM needed
- **Max hold time** — auto-closes positions after 8 hours (configurable)
- **Kill switch** — blocks new entries, never blocks exits
- **Stale order cleanup** — cancels unfilled entry orders after 15 minutes
- **Watchdog** — auto-restarts on connection failures (3 attempts)
- **Panic button** — one-click close all positions

### Self-Learning Journal
- **Entry thesis** — LLM logs WHY it took each trade, what it expects, what would prove it wrong
- **Exit autopsy** — LLM reviews what happened vs its thesis, grades itself, extracts a lesson
- **Skills file** — useful lessons auto-append to `skills.md`, noise gets stripped
- **Feedback loop** — skills.md is injected into every future trade prompt. The bot literally learns from its own mistakes.

### Inverse WSB Mode
- Scrapes r/wallstreetbets hot + new posts via Reddit JSON API
- Extracts tickers + sentiment (bullish/bearish) via local LLM
- **Reverses the sentiment** — WSB bullish = we lean bearish, WSB bearish = we lean bullish
- Fires senior analysis with the inverse bias
- Toggleable in Settings

### Dashboard
- **Equity curve** with BTC/SPY benchmark overlay (% return comparison)
- **Confidence vs P&L scatter plot** — see which confidence levels make money
- **Trade log** — every decision, every fill, every block. Click for rationale.
- **Settings** — kill switch, sizing %, max hold time, model selection, watchlist, master.md editor

## Configuration

All settings are in the Settings page (http://localhost:3000/settings) or directly in the database:

| Setting | Default | Description |
|---|---|---|
| `per_trade_pct` | 0.05 | Max trade size as fraction of equity |
| `max_hold_hours` | 8 | Auto-close positions after this many hours |
| `max_positions` | 20 | Max concurrent open positions |
| `min_confidence` | 0.60 | Minimum computed confidence to trade |
| `max_confidence` | 1.0 | Maximum confidence (set <1 to filter overconfident) |
| `senior_threshold` | 0.5 | TA strength score needed to trigger senior analysis |
| `senior_provider` | ollama | `ollama` (local) or `openrouter` (cloud) |
| `inverse_wsb` | true | Enable/disable inverse WSB mode |
| `allow_extended` | false | Trade equities during extended hours |

## File Structure

```
StocksRUs/
  master.md              # Trading rulebook (editable in Settings UI)
  start.bat              # One-click launcher with auto-restart
  setup.bat              # First-time setup
  web/                   # Next.js 15 app
    src/
      app/               # Pages + API routes
        api/
          cron/           # Scheduled jobs (TA scan, hard stops, reconcile, RSS, WSB)
          senior/         # Senior LLM analysis endpoint
          junior/         # Junior LLM ticker extraction
      lib/
        local-senior.ts   # Local LLM trade decision engine
        exits.ts          # Position closing + stop/TP enforcement
        guardrails.ts     # Risk management checks
        journal.ts        # Self-learning trade journal
        compute-confidence.ts  # Server-side confidence from raw indicators
        protective.ts     # Alpaca-native stop/TP order management
        rss-feeds.ts      # RSS + WSB scraping
        caveman.ts        # Prompt compression (token optimization)
        ta-strength.ts    # Deterministic TA scoring
      components/         # React UI components
    scripts/              # Diagnostic + migration scripts
      smoke-test.mjs      # Full regression test harness
  sidecar/               # FastAPI Python service
    services/            # yfinance data + TA indicators + candlestick patterns
```

## Disclaimer

This is a **paper-trading experiment**, not financial advice. The bot trades with fake money on Alpaca's paper-trading API. Do not use this with real money without extensive backtesting, risk management review, and understanding of the risks involved. Past paper-trading performance does not predict future results.

## License

MIT

## Credits

Built with [Claude Code](https://claude.ai/code) (Anthropic Opus 4.7) in a single overnight session. Architecture designed for paper trading and educational purposes.
