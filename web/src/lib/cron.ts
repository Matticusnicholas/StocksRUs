import "server-only";
import cron from "node-cron";

declare global {
  // eslint-disable-next-line no-var
  var __cronsRegistered: boolean | undefined;
}

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;

async function trigger(path: string) {
  try {
    const res = await fetch(`${BASE}${path}`, { method: "POST", cache: "no-store" });
    if (!res.ok) console.warn(`[cron] ${path} -> ${res.status}`);
  } catch (e) {
    console.warn(`[cron] ${path} failed:`, (e as Error).message);
  }
}

export function registerCronJobs() {
  if (global.__cronsRegistered) return;
  global.__cronsRegistered = true;

  // Poll news: RSS feeds every 2 min (replaces Finnhub — unlimited, no API key)
  cron.schedule("*/2 * * * *", () => void trigger("/api/cron/poll-rss"));

  // Inverse WSB: scrape r/wallstreetbets every 10 min, reverse their sentiment
  cron.schedule("*/10 * * * *", () => void trigger("/api/cron/poll-wsb"));

  // Reconcile open orders every 30s
  cron.schedule("*/30 * * * * *", () => void trigger("/api/cron/reconcile-orders"));

  // Hard stops: deterministic price-check of stop_loss / take_profit every 15s.
  // Skips positions already protected by an Alpaca-native order — only fires for
  // crypto fallbacks and equities where the protective order couldn't be placed.
  cron.schedule("*/15 * * * * *", () => void trigger("/api/cron/hard-stops"));

  // TA-only scan for crypto every 5 min (technicals often precede news in crypto)
  cron.schedule("*/5 * * * *", () => void trigger("/api/cron/ta-scan"));

  // Re-evaluate every open position every 15 min — HOLD/CLOSE decision per position
  cron.schedule("*/15 * * * *", () => void trigger("/api/cron/positions-review"));

  // Daily housekeeping at 03:15 — prunes news (7d), audit_log (30d),
  // positions_snapshot (30d), and compacts senior_analyses tech_snapshot (7d).
  cron.schedule("15 3 * * *", () => void trigger("/api/cron/prune-news"));

  // Watchdog: every 2 min, hit /api/health. If 3 consecutive checks fail
  // (DB down, Alpaca unreachable, sidecar dead), kill the process so
  // start.bat's retry loop can reboot everything fresh.
  let watchdogFails = 0;
  cron.schedule("*/2 * * * *", async () => {
    try {
      const res = await fetch(`${BASE}/api/health`, { cache: "no-store" });
      if (res.ok) {
        const body = await res.json() as { ok: boolean; services: Record<string, boolean> };
        const down = Object.entries(body.services).filter(([, v]) => !v).map(([k]) => k);
        if (down.length > 0) {
          watchdogFails++;
          console.warn(`[watchdog] services down: ${down.join(", ")} (${watchdogFails}/3)`);
        } else {
          watchdogFails = 0;
        }
      } else {
        watchdogFails++;
        console.warn(`[watchdog] health check HTTP ${res.status} (${watchdogFails}/3)`);
      }
    } catch (e) {
      watchdogFails++;
      console.warn(`[watchdog] health unreachable: ${(e as Error).message} (${watchdogFails}/3)`);
    }
    if (watchdogFails >= 3) {
      console.error("[watchdog] 3 consecutive failures — restarting process");
      process.exit(1);
    }
  });

  console.log("[cron] registered: poll-rss (2m), poll-news (5m), poll-wsb (10m), reconcile (30s), hard-stops (15s), ta-scan (5m), positions-review (15m), watchdog (2m), prune (daily 03:15)");
}
