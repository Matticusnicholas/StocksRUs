import "server-only";
import { closeAllPositions } from "./exits";

declare global {
  // eslint-disable-next-line no-var
  var __shutdownRegistered: boolean | undefined;
}

let shuttingDown = false;

async function panicClose(reason: string) {
  if (shuttingDown) return; // re-entrancy guard
  shuttingDown = true;
  console.warn(`[shutdown] ${reason} — closing all positions...`);
  try {
    const result = await Promise.race([
      closeAllPositions(reason),
      new Promise<{ attempted: number; closed: number; errors: unknown[] }>((resolve) =>
        setTimeout(() => resolve({ attempted: -1, closed: -1, errors: [{ error: "timeout" }] }), 8000),
      ),
    ]);
    console.warn(`[shutdown] close-all result:`, JSON.stringify(result));
  } catch (e) {
    console.error(`[shutdown] close-all crashed:`, (e as Error).message);
  }
}

export function registerShutdownHooks() {
  if (global.__shutdownRegistered) return;
  global.__shutdownRegistered = true;

  // SIGINT: Ctrl+C. SIGTERM: kill / npm run dev stopping concurrently child.
  // SIGHUP: terminal closed. SIGBREAK: Ctrl+Break on Windows.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const;
  for (const sig of signals) {
    process.on(sig, async () => {
      await panicClose(`signal_${sig}`);
      process.exit(0);
    });
  }

  // Last-ditch handlers for unhandled errors
  process.on("uncaughtException", async (err) => {
    console.error("[uncaughtException]", err);
    await panicClose(`uncaughtException: ${err.message}`);
    process.exit(1);
  });
  process.on("unhandledRejection", async (reason) => {
    console.error("[unhandledRejection]", reason);
    await panicClose(`unhandledRejection: ${String(reason).slice(0, 200)}`);
    process.exit(1);
  });

  console.log("[shutdown] panic-close hooks registered (SIGINT/SIGTERM/SIGHUP/SIGBREAK + uncaught*)");
}
