import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { tradeTickets, executedTrades, seniorAnalyses } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { parseJson } from "@/lib/db/json";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(200, Number(url.searchParams.get("limit") ?? 100));

  const rows = await db
    .select({
      ticket: tradeTickets,
      executed: executedTrades,
      senior: {
        rationale: seniorAnalyses.rationale,
        model: seniorAnalyses.model,
        techSnapshot: seniorAnalyses.techSnapshot,
      },
    })
    .from(tradeTickets)
    .leftJoin(executedTrades, eq(executedTrades.ticketId, tradeTickets.id))
    .leftJoin(seniorAnalyses, eq(seniorAnalyses.id, tradeTickets.seniorAnalysisId))
    .orderBy(desc(tradeTickets.createdAt))
    .limit(limit);

  const trades = rows.map((r) => ({
    ...r,
    senior: r.senior
      ? { ...r.senior, techSnapshot: parseJson<unknown>(r.senior.techSnapshot, null) }
      : null,
  }));

  return NextResponse.json({ trades });
}
