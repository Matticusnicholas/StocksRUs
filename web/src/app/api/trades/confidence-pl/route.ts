import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { tradeTickets, executedTrades } from "@/lib/db/schema";
import { eq, and, sql, desc } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await db.execute(sql`
    SELECT tt.symbol, tt.confidence,
           entry_et.filled_avg_price AS entry_price,
           exit_et.filled_avg_price AS exit_price,
           exit_et.filled_qty AS qty,
           exit_et.filled_at AS closed_at
    FROM trade_tickets tt
    JOIN executed_trades entry_et
      ON entry_et.ticket_id = tt.id
      AND entry_et.side = LOWER(tt.action)
      AND entry_et.status = 'filled'
    JOIN executed_trades exit_et
      ON exit_et.ticket_id = tt.id
      AND exit_et.side != LOWER(tt.action)
      AND exit_et.status = 'filled'
    WHERE tt.action = 'BUY'
    ORDER BY exit_et.filled_at DESC
    LIMIT 200
  `);

  const points = (rows[0] as unknown as unknown[]).map((r: unknown) => {
    const row = r as Record<string, unknown>;
    const entry = Number(row.entry_price);
    const exit = Number(row.exit_price);
    const qty = Number(row.qty);
    const pl = (exit - entry) * qty;
    const plPct = entry > 0 ? ((exit - entry) / entry) * 100 : 0;
    return {
      symbol: String(row.symbol),
      confidence: Number(Number(row.confidence).toFixed(2)),
      pl: Math.round(pl * 100) / 100,
      plPct: Math.round(plPct * 100) / 100,
      closedAt: row.closed_at,
    };
  });

  return NextResponse.json({ points });
}
