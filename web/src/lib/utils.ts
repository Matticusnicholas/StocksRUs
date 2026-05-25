import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function fmtUSD(n: number | null | undefined, opts: { signed?: boolean } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const abs = Math.abs(n);
  const sign = opts.signed ? (n >= 0 ? "+" : "−") : n < 0 ? "−" : "";
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtPct(n: number | null | undefined, opts: { signed?: boolean } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const sign = opts.signed ? (n >= 0 ? "+" : "") : "";
  return `${sign}${(n * 100).toFixed(2)}%`;
}

export function fmtTime(d: Date | string | number | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" || typeof d === "number" ? new Date(d) : d;
  return date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function fmtDateTime(d: Date | string | number | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" || typeof d === "number" ? new Date(d) : d;
  return date.toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });
}

export function pnlClass(n: number | null | undefined) {
  if (n === null || n === undefined || n === 0) return "text-muted-foreground";
  return n > 0 ? "text-gain" : "text-loss";
}

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}
