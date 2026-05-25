# StocksRUs

Tiered-AI paper-trading experiment. A local Windows web app that:

1. Polls **Finnhub** for stock news minute-by-minute
2. Has a **local junior LLM** (`gemma4:e2b` via Ollama) dedupe and triage every article
3. Hands high-signal events to a **senior LLM** (Grok-4 / Grok-4-Fast via OpenRouter) which combines news with **yfinance OHLCV + classical TA / candlestick patterns** to produce a structured trade ticket
4. **Auto-executes paper trades** on Alpaca, gated by hard guardrails (kill switch, per-trade $ cap, daily $ cap, max open positions, ticker allowlist, min confidence, market-hours check)
5. Shows it all in a **WallStreetBets-themed** dashboard

> Paper money only. This is an experiment-rig, not investment advice.

---

## Architecture

```
                  ┌──────────────────────────┐
                  │  Finnhub /news + /company-news (poll 60s) │
                  └────────────────┬─────────┘
                                   ▼
                  ┌──────────────────────────┐
                  │  Next.js  (web/, port 3000)              │
                  │  ─ cron poller                            │
                  │  ─ junior pipeline → Ollama (gemma4:e2b) │
                  │  ─ dedup: sha256 + nomic-embed cosine     │
                  │  ─ senior pipeline → OpenRouter (Grok)    │
                  │  ─ guardrails + Alpaca execution          │
                  │  ─ shadcn/ui dashboard                    │
                  └──────┬─────────┬─────────┬───────────────┘
                         │         │         │
              ┌──────────▼──┐ ┌────▼────┐ ┌──▼──────────────┐
              │  MariaDB    │ │ Sidecar │ │ Alpaca paper API│
              │ (stocksrus) │ │ FastAPI │ └─────────────────┘
              └─────────────┘ │  :8001  │
                              │ yfinance│
                              │ TA/cdl  │
                              └─────────┘
```

---

## First-time setup (Windows)

### 1. Install prerequisites
- **Node.js 24 LTS** — https://nodejs.org
- **Python 3.13** — https://python.org  (check "Add to PATH")
- **MariaDB 11.x** — https://mariadb.org/download (install as Windows service)
- **Ollama** — https://ollama.com/download/windows

### 2. Provision the database
Open HeidiSQL or run `mysql -u root -p`, then:

```sql
CREATE DATABASE stocksrus;
CREATE USER 'stocksrus'@'localhost' IDENTIFIED BY 'changeme';
GRANT ALL ON stocksrus.* TO 'stocksrus'@'localhost';
FLUSH PRIVILEGES;
```

### 3. Pull local models
```powershell
ollama pull gemma4:e2b
ollama pull nomic-embed-text
```
If `gemma4:e2b` isn't available, run `ollama list` to see what is, and edit `OLLAMA_JUNIOR_MODEL` in `web/.env.local`. `gemma2:2b` is a clean fallback.

### 4. Get free API keys
| Service | URL | Why |
|---|---|---|
| Alpaca (Paper) | https://alpaca.markets → Paper Trading → API Keys | Trade execution |
| Finnhub | https://finnhub.io → free account | News feed |
| OpenRouter | https://openrouter.ai → add ~$5 credit | Senior LLM (Grok) |

### 5. Configure env
```powershell
Copy-Item .env.example web\.env.local
Copy-Item .env.example sidecar\.env
```
Fill in `DATABASE_URL`, `FINNHUB_API_KEY`, `OPENROUTER_API_KEY`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` in both files.

### 6. Install deps + migrate
```powershell
npm install
npm --prefix web install
pip install -r sidecar/requirements.txt
npm run db:push
```

### 7. Boot
```powershell
npm run dev
```
Open http://localhost:3000.  Go to **Settings** first — **kill switch defaults to ON**.  Add tickers to your watchlist (e.g. SPY, AAPL, NVDA, TSLA).

---

## Smoke test

1. With kill switch ON, watch `/news` populate within 60s.  Confirm articles get tagged with tickers + a `movement_score`.
2. In MariaDB, manually bump a `junior_analyses.movement_score` to `0.9` to force a senior run.  Confirm a row appears in `/trades` with status `blocked` (reason: kill_switch).
3. Set `per_trade_cap = 1`, `daily_cap = 1`, `min_confidence = 0`, allowlist = `['SPY']`, kill switch OFF, during market hours.  Force one senior analysis → confirm Alpaca fills a $1 SPY order.
4. Flip kill switch back ON.

---

## Layout

```
StocksRUs/
├── master.md          # TA + candlestick reference fed verbatim to senior LLM
├── web/               # Next.js 16 App Router + TS
└── sidecar/           # Python FastAPI (yfinance + TA)
```

---

## Risks / honest flags

- **Ollama CPU latency** — `gemma4:e2b` takes 2–8s per call on CPU. The junior queue is serialized (concurrency 1) so a large watchlist will back up. GPU recommended.
- **Finnhub free tier** — 60 req/min. The poller caps watchlist at ~50 symbols.
- **Alpaca market hours** — 9:30–16:00 ET only for notional/fractional orders. Guardrails enforce.
- **API keys plaintext in DB** — fine for local single-user; encrypt before sharing this app.
- **OpenRouter model slugs shift** — currently using `x-ai/grok-4.3` (default) and `x-ai/grok-4.20`. The older `x-ai/grok-4` and `x-ai/grok-4-fast` were deprecated. Re-check the dashboard if you see a 404.
- **TA-Lib on Windows** — painful native build; the sidecar uses `pandas-ta` by default and works without TA-Lib.
