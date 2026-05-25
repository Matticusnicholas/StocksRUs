import "server-only";
import fs from "node:fs/promises";
import path from "node:path";

const MASTER_PATH = path.resolve(process.cwd(), "..", "master.md");

let cache: { content: string; mtime: number } | null = null;

export async function readMasterMd(): Promise<string> {
  const stat = await fs.stat(MASTER_PATH);
  const mtime = stat.mtimeMs;
  if (!cache || cache.mtime !== mtime) {
    const content = await fs.readFile(MASTER_PATH, "utf8");
    cache = { content, mtime };
  }
  return cache.content;
}

export async function writeMasterMd(content: string): Promise<void> {
  await fs.writeFile(MASTER_PATH, content, "utf8");
  cache = null;
}

export function masterMdPath(): string {
  return MASTER_PATH;
}
