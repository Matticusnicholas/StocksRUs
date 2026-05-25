import "server-only";
import { db } from "./db/client";
import { tradeJournal, tradeTickets, executedTrades, seniorAnalyses } from "./db/schema";
import { eq, desc, and, isNotNull, sql } from "drizzle-orm";
import { ollama } from "./ollama";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";

const SKILLS_PATH = resolve(process.cwd(), "..", "skills.md");
const MAX_LESSONS = 30;

function getModel(): string {
  return process.env.OLLAMA_SENIOR_MODEL ?? "qwen3:8b";
}

// ── ENTRY THESIS ──
// Called right after a trade fills. The LLM writes WHY it took this trade,
// what it expects, and what would prove it wrong.
export async function writeEntryThesis(ticketId: number) {
  const [tt] = await db.select().from(tradeTickets).where(eq(tradeTickets.id, ticketId)).limit(1);
  if (!tt || tt.action === "SKIP") return;

  const [sa] = await db.select().from(seniorAnalyses).where(eq(seniorAnalyses.id, tt.seniorAnalysisId)).limit(1);
  const rationale = sa?.rationale ?? "";
  const techSnap = sa?.techSnapshot ? JSON.stringify(sa.techSnapshot).slice(0, 2000) : "";

  // Load current skills for context
  const skills = loadSkills();

  const prompt = `You are reviewing a trade you just entered. Write a structured journal entry.

TRADE: ${tt.action} ${tt.symbol} at ~$${tt.dollarSize}
STOP: ${tt.stopLoss ?? "none"} | TARGET: ${tt.takeProfit ?? "none"}
YOUR ANALYSIS AT ENTRY: ${rationale}
TECH SNAPSHOT: ${techSnap.slice(0, 1000)}
${skills ? "\nYOUR PAST LESSONS:\n" + skills.slice(0, 1500) : ""}

Write exactly 3 lines, no labels, no markdown:
Line 1 — THESIS: Why you took this trade (cite specific indicators/patterns)
Line 2 — EXPECT: What you expect to happen and by when
Line 3 — INVALID: What would prove your thesis wrong — the specific signal that means you were wrong`;

  try {
    const resp = await ollama.chat({
      model: getModel(),
      options: { temperature: 0.3, num_ctx: 4096 },
      messages: [{ role: "user", content: prompt }],
    });
    const lines = (resp.message?.content ?? "").split("\n").filter(Boolean);

    await db.insert(tradeJournal).values({
      ticketId,
      symbol: tt.symbol,
      action: tt.action,
      entryThesis: lines[0]?.slice(0, 500) ?? rationale.slice(0, 500),
      expectedOutcome: lines[1]?.slice(0, 500) ?? null,
      invalidation: lines[2]?.slice(0, 500) ?? null,
      createdAt: new Date(),
    });
  } catch (e) {
    // Fallback: store the raw rationale as the thesis
    await db.insert(tradeJournal).values({
      ticketId,
      symbol: tt.symbol,
      action: tt.action,
      entryThesis: rationale.slice(0, 500),
      createdAt: new Date(),
    });
  }
}

// ── EXIT AUTOPSY ──
// Called when a position closes. Reviews what happened vs the thesis,
// grades itself, and extracts a lesson.
export async function writeExitAutopsy(ticketId: number, exitReason: string, exitDetail: string) {
  const [journal] = await db.select().from(tradeJournal).where(eq(tradeJournal.ticketId, ticketId)).limit(1);
  if (!journal) return;

  // Get entry and exit prices
  const [entryFill] = await db.select().from(executedTrades)
    .where(and(eq(executedTrades.ticketId, ticketId), eq(executedTrades.status, "filled")))
    .orderBy(desc(executedTrades.submittedAt)).limit(1);

  const entryPrice = entryFill?.filledAvgPrice ? Number(entryFill.filledAvgPrice) : 0;
  const skills = loadSkills();

  const prompt = `You are reviewing a trade that just closed. Be brutally honest.

TRADE: ${journal.action} ${journal.symbol}
ENTRY PRICE: ~$${entryPrice}
EXIT REASON: ${exitReason} — ${exitDetail}

YOUR THESIS AT ENTRY: ${journal.entryThesis ?? "(none)"}
WHAT YOU EXPECTED: ${journal.expectedOutcome ?? "(none)"}
WHAT WOULD INVALIDATE: ${journal.invalidation ?? "(none)"}
${skills ? "\nYOUR EXISTING LESSONS:\n" + skills.slice(0, 1500) : ""}

Respond with exactly 4 lines, no labels:
Line 1 — AUTOPSY: What actually happened vs your thesis (1 sentence)
Line 2 — THESIS_CORRECT: yes or no
Line 3 — LESSON: One specific actionable takeaway for future trades on this symbol or pattern. Be concrete (e.g., "DOGE reversal longs fail when BTC is trending down" not "be more careful")
Line 4 — USEFUL: yes if this lesson is a real pattern worth remembering, no if it was just random noise/bad luck`;

  try {
    const resp = await ollama.chat({
      model: getModel(),
      options: { temperature: 0.3, num_ctx: 4096 },
      messages: [{ role: "user", content: prompt }],
    });
    const lines = (resp.message?.content ?? "").split("\n").filter(Boolean);

    const thesisCorrect = lines[1]?.toLowerCase().includes("yes") ?? false;
    const useful = lines[3]?.toLowerCase().includes("yes") ?? false;

    await db.update(tradeJournal).set({
      exitAutopsy: lines[0]?.slice(0, 500) ?? exitDetail,
      thesisCorrect,
      timingCorrect: exitReason === "take_profit",
      sizingCorrect: true, // TODO: could check if sizing was appropriate
      lesson: lines[2]?.slice(0, 500) ?? null,
      lessonUseful: useful,
      closedAt: new Date(),
    }).where(eq(tradeJournal.id, journal.id));

    // Append this trade to skills file if the lesson is useful
    if (useful && lines[2]) {
      appendSkill(
        journal.symbol, journal.action, thesisCorrect, lines[2],
        journal.entryThesis,  // thesis goes above the lesson
        lines[0],             // autopsy result goes between
      );
    }
  } catch {
    await db.update(tradeJournal).set({
      exitAutopsy: `${exitReason}: ${exitDetail}`.slice(0, 500),
      thesisCorrect: exitReason === "take_profit",
      closedAt: new Date(),
    }).where(eq(tradeJournal.id, journal.id));
  }
}

// ── SKILLS FILE ──
// Auto-generated from the journal. Contains the top 30 most useful
// lessons, weighted by recency. Noise gets stripped. This file is
// injected into the senior prompt so the bot learns from its own history.

// Append a complete trade block to skills.md — thesis + result + lesson together.
export function appendSkill(
  symbol: string,
  action: string,
  win: boolean,
  lesson: string,
  thesis?: string | null,
  autopsy?: string | null,
) {
  const header = `# Trading Journal
# Each entry is a completed trade with thesis → result → lesson.
# The bot wrote these itself. Noise is stripped — only useful lessons stay.
# Most recent trades on top. Max ${MAX_LESSONS} entries.
`;

  let existing = "";
  if (existsSync(SKILLS_PATH)) {
    existing = readFileSync(SKILLS_PATH, "utf8");
  }

  // Split into trade blocks (separated by ---)
  const blocks = existing
    .split("\n---\n")
    .map((b) => b.trim())
    .filter((b) => b && !b.startsWith("# Trading Journal"));

  // Build new trade block
  const outcome = win ? "WIN" : "LOSS";
  const date = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = [`## ${symbol} ${action} [${outcome}] — ${date}`];
  if (thesis) lines.push(`Thesis: ${thesis.slice(0, 200)}`);
  if (autopsy) lines.push(`Result: ${autopsy.slice(0, 200)}`);
  lines.push(`Lesson: ${lesson.slice(0, 300)}`);

  // Prepend new block (most recent first)
  blocks.unshift(lines.join("\n"));

  // Prune oldest
  const pruned = blocks.slice(0, MAX_LESSONS);

  writeFileSync(SKILLS_PATH, header + "\n" + pruned.join("\n---\n") + "\n", "utf8");
}

// Strip a lesson the bot decides was noise (called during periodic review)
export function stripNoise() {
  if (!existsSync(SKILLS_PATH)) return;
  const content = readFileSync(SKILLS_PATH, "utf8");
  const lines = content.split("\n");
  // Keep header + non-empty lesson lines. Actual noise-stripping happens
  // when lessonUseful=false — those never get appended in the first place.
  // This function exists for future LLM-driven cleanup passes.
  const cleaned = lines.filter((l) => l.startsWith("#") || l.startsWith("- ["));
  writeFileSync(SKILLS_PATH, cleaned.join("\n") + "\n", "utf8");
}

export function loadSkills(): string {
  try {
    if (existsSync(SKILLS_PATH)) return readFileSync(SKILLS_PATH, "utf8");
  } catch { /* missing file is fine */ }
  return "";
}
