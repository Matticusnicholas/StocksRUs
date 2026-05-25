// Boots once when the Next.js server starts. Registers in-process cron jobs.
// https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerCronJobs } = await import("./lib/cron");
    const { registerShutdownHooks } = await import("./lib/shutdown");
    registerShutdownHooks();
    registerCronJobs();
  }
}
