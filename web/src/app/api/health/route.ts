import { NextResponse } from "next/server";
import { pool } from "@/lib/db/client";
import { ollamaUp } from "@/lib/ollama";
import { sidecarUp } from "@/lib/sidecar";
import { alpacaUp } from "@/lib/alpaca";
import { openrouterUp } from "@/lib/openrouter";

export const dynamic = "force-dynamic";

async function dbUp(): Promise<boolean> {
  try {
    const conn = await pool.getConnection();
    await conn.query("SELECT 1");
    conn.release();
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  const [db, ollama, sidecar, alpaca, openrouter] = await Promise.all([
    dbUp(),
    ollamaUp(),
    sidecarUp(),
    alpacaUp(),
    openrouterUp(),
  ]);
  const all = db && ollama && sidecar && alpaca && openrouter;
  return NextResponse.json(
    { ok: all, services: { db, ollama, sidecar, alpaca, openrouter }, asof: new Date().toISOString() },
    { status: all ? 200 : 503 },
  );
}
