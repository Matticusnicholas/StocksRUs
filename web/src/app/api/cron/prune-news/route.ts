import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { newsArticles, auditLog, positionsSnapshot, seniorAnalyses } from "@/lib/db/schema";
import { lt, and, isNotNull } from "drizzle-orm";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

// Daily housekeeping. Despite the route name (prune-news, kept for backward compat),
// this prunes the bulk-growth tables on a tiered schedule:
//   news_articles:      drop rows older than 7 days
//   audit_log:          drop rows older than 30 days
//   positions_snapshot: drop rows older than 30 days
//   senior_analyses:    keep row forever, but NULL tech_snapshot after 7 days
//                       (preserves rationale + ticket history while dropping the
//                        bulky 17KB candle JSON)
export async function POST() {
  const now = Date.now();
  const cut7 = new Date(now - 7 * DAY_MS);
  const cut30 = new Date(now - 30 * DAY_MS);

  function affected(r: unknown): number {
    return (
      (r as { affectedRows?: number } | undefined)?.affectedRows ??
      (Array.isArray(r) ? (r[0] as { affectedRows?: number } | undefined)?.affectedRows : undefined) ??
      0
    );
  }

  const r1 = await db.delete(newsArticles).where(lt(newsArticles.publishedAt, cut7));
  const r2 = await db.delete(auditLog).where(lt(auditLog.ts, cut30));
  const r3 = await db.delete(positionsSnapshot).where(lt(positionsSnapshot.snapshotAt, cut30));
  const r4 = await db
    .update(seniorAnalyses)
    .set({ techSnapshot: null })
    .where(and(lt(seniorAnalyses.createdAt, cut7), isNotNull(seniorAnalyses.techSnapshot)));

  const result = {
    news_articles_deleted: affected(r1),
    audit_log_deleted: affected(r2),
    positions_snapshot_deleted: affected(r3),
    senior_snapshots_compacted: affected(r4),
  };

  await db.insert(auditLog).values({
    actor: "cron",
    action: "prune-all",
    payload: { cut7: cut7.toISOString(), cut30: cut30.toISOString(), ...result },
  });

  return NextResponse.json({ ok: true, ...result });
}
