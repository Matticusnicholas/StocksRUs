"use client";
import useSWR from "swr";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtDateTime } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type Article = {
  id: number;
  source: string;
  url: string;
  headline: string;
  body: string | null;
  publishedAt: string;
  tickers: string[] | null;
  movementScore: string | null;
  reason: string | null;
  isDuplicateOf: number | null;
};

function scoreVariant(s: number) {
  if (s >= 0.7) return "gain" as const;
  if (s >= 0.4) return "warn" as const;
  return "outline" as const;
}

export default function NewsPage() {
  const { data } = useSWR<{ articles: Article[] }>("/api/news?limit=100", fetcher, { refreshInterval: 15_000 });
  const articles = data?.articles ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-bold font-mono tracking-tight">
          <span className="text-muted-foreground">{">"}</span> news_feed
          <span className="animate-ticker-blink text-gain ml-1">_</span>
        </h1>
        <p className="text-sm text-muted-foreground font-mono">
          finnhub → junior LLM. score &geq; threshold escalates to senior. duplicates collapsed.
        </p>
      </div>

      {articles.length === 0 && (
        <div className="text-center text-muted-foreground py-12 font-mono text-sm">
          no articles yet. give the cron a minute, or check /api/health.
        </div>
      )}

      <div className="space-y-2">
        {articles.map((a) => {
          const score = a.movementScore ? Number(a.movementScore) : null;
          const isDup = a.isDuplicateOf != null;
          return (
            <Card key={a.id} className="p-4 hover:border-accent/50 transition-colors">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    {score != null && (
                      <Badge variant={scoreVariant(score)} className="font-mono">
                        score {score.toFixed(2)}
                      </Badge>
                    )}
                    {isDup && (
                      <Badge variant="outline" className="text-muted-foreground">
                        dup
                      </Badge>
                    )}
                    {(a.tickers ?? []).map((t) => (
                      <Badge key={t} variant="secondary" className="font-mono">
                        ${t}
                      </Badge>
                    ))}
                    <span className="text-xs text-muted-foreground font-mono ml-auto">
                      {a.source} · {fmtDateTime(a.publishedAt)}
                    </span>
                  </div>
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold hover:text-accent inline-flex items-center gap-1"
                  >
                    {a.headline}
                    <ExternalLink className="h-3 w-3 opacity-50" />
                  </a>
                  {a.body && <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{a.body}</p>}
                  {a.reason && a.reason !== "near_duplicate" && (
                    <p className="text-xs text-muted-foreground mt-2 font-mono italic">
                      junior: {a.reason}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
