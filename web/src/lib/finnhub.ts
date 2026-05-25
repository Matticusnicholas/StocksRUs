import "server-only";

const BASE = "https://finnhub.io/api/v1";

export type FinnhubArticle = {
  category: string;
  datetime: number; // unix seconds
  headline: string;
  id: number;
  image: string;
  related: string; // comma-separated tickers
  source: string;
  summary: string;
  url: string;
};

function key() {
  const k = process.env.FINNHUB_API_KEY;
  if (!k) throw new Error("FINNHUB_API_KEY not set");
  return k;
}

async function fetchJson<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const usp = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), token: key() });
  const url = `${BASE}${path}?${usp.toString()}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Finnhub ${path} ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function getCompanyNews(symbol: string, from: string, to: string): Promise<FinnhubArticle[]> {
  return fetchJson<FinnhubArticle[]>("/company-news", { symbol, from, to });
}

export async function getGeneralNews(category = "general"): Promise<FinnhubArticle[]> {
  return fetchJson<FinnhubArticle[]>("/news", { category });
}

export async function getCryptoNews(): Promise<FinnhubArticle[]> {
  return getGeneralNews("crypto");
}

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
