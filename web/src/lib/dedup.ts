import "server-only";
import crypto from "node:crypto";
import { db } from "./db/client";
import { newsArticles } from "./db/schema";
import { gte } from "drizzle-orm";

export function contentHash(headline: string, body: string | null | undefined): string {
  const normalized = `${headline}\n${body ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export function packEmbedding(vec: number[]): Buffer {
  const buf = Buffer.alloc(vec.length * 4);
  for (let i = 0; i < vec.length; i++) buf.writeFloatLE(vec[i], i * 4);
  return buf;
}

export function unpackEmbedding(buf: Buffer): number[] {
  const out = new Array<number>(buf.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = buf.readFloatLE(i * 4);
  return out;
}

export function cosineSim(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const DUP_THRESHOLD = 0.92;

export async function findNearDuplicate(
  newEmbedding: number[],
  selfId?: number,
): Promise<{ articleId: number; sim: number } | null> {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ id: newsArticles.id, embedding: newsArticles.embedding })
    .from(newsArticles)
    .where(gte(newsArticles.publishedAt, cutoff));

  let best: { id: number; sim: number } | null = null;
  for (const r of rows) {
    if (!r.embedding || (selfId && r.id === selfId)) continue;
    const vec = unpackEmbedding(r.embedding as unknown as Buffer);
    const sim = cosineSim(newEmbedding, vec);
    if (sim >= DUP_THRESHOLD && (!best || sim > best.sim)) best = { id: r.id, sim };
  }
  return best ? { articleId: best.id, sim: best.sim } : null;
}
