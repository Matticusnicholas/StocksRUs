import "server-only";
import PQueue from "p-queue";

declare global {
  // eslint-disable-next-line no-var
  var __juniorQueue: PQueue | undefined;
  // eslint-disable-next-line no-var
  var __seniorQueue: PQueue | undefined;
}

// Serialize local Ollama calls (CPU-bound, 2-8s each)
export const juniorQueue = global.__juniorQueue ?? new PQueue({ concurrency: 1 });
// Senior pipeline can run a couple in flight; OpenRouter is the bottleneck
export const seniorQueue = global.__seniorQueue ?? new PQueue({ concurrency: 2 });

if (process.env.NODE_ENV !== "production") {
  global.__juniorQueue = juniorQueue;
  global.__seniorQueue = seniorQueue;
}
