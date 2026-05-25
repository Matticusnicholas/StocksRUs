import { NextResponse } from "next/server";
import { closeAllPositions } from "@/lib/exits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  let body: { reason?: string } = {};
  try {
    body = (await req.json()) as { reason?: string };
  } catch {
    /* body optional */
  }
  // Manual close-all = user pressed the panic button; close everything regardless
  // of stop_loss protection. The shutdown path uses force=false so positions with
  // stops survive an intentional/crash restart.
  const result = await closeAllPositions(body.reason ?? "manual_panic", { force: true });
  return NextResponse.json({ ok: result.errors.length === 0, ...result });
}
