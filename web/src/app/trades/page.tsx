"use client";
import useSWR from "swr";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDateTime, fmtUSD, pnlClass } from "@/lib/utils";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type TradeRow = {
  ticket: {
    id: number;
    seniorAnalysisId: number;
    action: "BUY" | "SELL" | "SKIP";
    symbol: string;
    dollarSize: string;
    stopLoss: string | null;
    takeProfit: string | null;
    confidence: string | null;
    status: string;
    blockReason: string | null;
    createdAt: string;
  };
  executed: null | {
    alpacaOrderId: string;
    filledQty: string | null;
    filledAvgPrice: string | null;
    filledAt: string | null;
    status: string;
  };
  senior: {
    rationale: string | null;
    model: string | null;
    techSnapshot: unknown;
  } | null;
};

function statusVariant(s: string) {
  if (s === "filled") return "gain" as const;
  if (s === "submitted") return "warn" as const;
  if (s === "blocked" || s === "rejected") return "loss" as const;
  if (s === "skipped") return "outline" as const;
  return "secondary" as const;
}

function actionVariant(a: string) {
  if (a === "BUY") return "gain" as const;
  if (a === "SELL") return "loss" as const;
  return "outline" as const;
}

export default function TradesPage() {
  const { data } = useSWR<{ trades: TradeRow[] }>("/api/trades?limit=200", fetcher, { refreshInterval: 15_000 });
  const trades = data?.trades ?? [];
  const [open, setOpen] = useState<TradeRow | null>(null);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-bold font-mono tracking-tight">
          <span className="text-muted-foreground">{">"}</span> trade_log
          <span className="animate-ticker-blink text-gain ml-1">_</span>
        </h1>
        <p className="text-sm text-muted-foreground font-mono">
          every senior decision, every blocked / filled order. click for rationale.
        </p>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm font-mono">
          <thead className="bg-secondary/40">
            <tr className="text-xs text-muted-foreground uppercase">
              <th className="text-left p-3">Time</th>
              <th className="text-left">Symbol</th>
              <th className="text-left">Action</th>
              <th className="text-right">Size</th>
              <th className="text-right">Conf</th>
              <th className="text-left">Status</th>
              <th className="text-left">Reason / Order</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => (
              <tr
                key={t.ticket.id}
                className="border-t border-border/40 hover:bg-secondary/30 cursor-pointer"
                onClick={() => setOpen(t)}
              >
                <td className="p-3 text-muted-foreground">{fmtDateTime(t.ticket.createdAt)}</td>
                <td className="font-semibold">{t.ticket.symbol}</td>
                <td>
                  <Badge variant={actionVariant(t.ticket.action)}>{t.ticket.action}</Badge>
                </td>
                <td className="text-right">{fmtUSD(Number(t.ticket.dollarSize))}</td>
                <td className={`text-right ${pnlClass(Number(t.ticket.confidence ?? 0) - 0.6)}`}>
                  {t.ticket.confidence ? Number(t.ticket.confidence).toFixed(2) : "—"}
                </td>
                <td>
                  <Badge variant={statusVariant(t.ticket.status)} className="uppercase">
                    {t.ticket.status}
                  </Badge>
                </td>
                <td className="text-muted-foreground text-xs">
                  {t.ticket.blockReason ?? t.executed?.alpacaOrderId ?? ""}
                </td>
              </tr>
            ))}
            {trades.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted-foreground">
                  no trades yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          {open && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">
                  {open.ticket.symbol} · {open.ticket.action} · {fmtUSD(Number(open.ticket.dollarSize))}
                </DialogTitle>
                <div className="flex gap-2 flex-wrap text-xs text-muted-foreground font-mono pt-2">
                  <Badge variant={statusVariant(open.ticket.status)}>{open.ticket.status}</Badge>
                  {open.senior?.model && <Badge variant="outline">{open.senior.model}</Badge>}
                  <span>created {fmtDateTime(open.ticket.createdAt)}</span>
                </div>
              </DialogHeader>

              {open.ticket.blockReason && (
                <div className="text-sm font-mono text-loss">block: {open.ticket.blockReason}</div>
              )}

              {open.senior?.rationale && (
                <div>
                  <div className="text-xs uppercase text-muted-foreground mb-1 font-mono">rationale</div>
                  <div className="text-sm whitespace-pre-wrap leading-relaxed">{open.senior.rationale}</div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4 text-sm font-mono">
                <div>
                  <div className="text-xs uppercase text-muted-foreground">stop</div>
                  <div>{open.ticket.stopLoss ? fmtUSD(Number(open.ticket.stopLoss)) : "—"}</div>
                </div>
                <div>
                  <div className="text-xs uppercase text-muted-foreground">target</div>
                  <div>{open.ticket.takeProfit ? fmtUSD(Number(open.ticket.takeProfit)) : "—"}</div>
                </div>
                {open.executed && (
                  <>
                    <div>
                      <div className="text-xs uppercase text-muted-foreground">filled qty</div>
                      <div>{open.executed.filledQty ?? "—"}</div>
                    </div>
                    <div>
                      <div className="text-xs uppercase text-muted-foreground">avg fill</div>
                      <div>{open.executed.filledAvgPrice ? fmtUSD(Number(open.executed.filledAvgPrice)) : "—"}</div>
                    </div>
                  </>
                )}
              </div>

              {open.senior?.techSnapshot != null && (
                <details>
                  <summary className="text-xs uppercase text-muted-foreground cursor-pointer font-mono">
                    tech snapshot
                  </summary>
                  <pre className="text-xs mt-2 p-3 bg-background rounded border border-border overflow-x-auto">
                    {JSON.stringify(open.senior.techSnapshot, null, 2)}
                  </pre>
                </details>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
