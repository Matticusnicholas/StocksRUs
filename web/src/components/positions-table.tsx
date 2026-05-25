"use client";
import useSWR from "swr";
import { fmtUSD, fmtPct, pnlClass } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type AlpacaPositionsResp = {
  ok: boolean;
  account?: { cash: string; equity: string; buying_power: string };
  positions?: Array<{
    symbol: string;
    qty: string;
    avg_entry_price: string;
    market_value: string;
    unrealized_pl: string;
    unrealized_plpc: string;
    current_price: string;
  }>;
  clock?: { is_open: boolean };
  error?: string;
};

export function PositionsTable() {
  const { data } = useSWR<AlpacaPositionsResp>("/api/alpaca/positions", fetcher, { refreshInterval: 15_000 });
  if (!data) return <div className="text-muted-foreground text-sm">Loading…</div>;
  if (!data.ok)
    return <div className="text-loss text-sm font-mono">Alpaca unreachable: {data.error}</div>;
  const pos = data.positions ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-sm font-mono">
        <div>
          equity <span className="text-foreground">{fmtUSD(Number(data.account?.equity))}</span>
        </div>
        <div>
          cash <span className="text-foreground">{fmtUSD(Number(data.account?.cash))}</span>
        </div>
        <div>
          buying-power <span className="text-foreground">{fmtUSD(Number(data.account?.buying_power))}</span>
        </div>
        <Badge variant={data.clock?.is_open ? "gain" : "warn"} className="ml-auto">
          market {data.clock?.is_open ? "OPEN" : "CLOSED"}
        </Badge>
      </div>

      {pos.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center border border-dashed border-border rounded-md">
          no open positions
        </div>
      ) : (
        <table className="w-full text-sm font-mono">
          <thead>
            <tr className="text-xs text-muted-foreground uppercase">
              <th className="text-left py-2">Symbol</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Avg</th>
              <th className="text-right">Last</th>
              <th className="text-right">Mkt Val</th>
              <th className="text-right">P&amp;L</th>
              <th className="text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {pos.map((p) => {
              const pl = Number(p.unrealized_pl);
              const plpc = Number(p.unrealized_plpc);
              return (
                <tr key={p.symbol} className="border-t border-border/50 hover:bg-secondary/30">
                  <td className="py-2 font-semibold">{p.symbol}</td>
                  <td className="text-right">{Number(p.qty).toFixed(4)}</td>
                  <td className="text-right">{fmtUSD(Number(p.avg_entry_price))}</td>
                  <td className="text-right">{fmtUSD(Number(p.current_price))}</td>
                  <td className="text-right">{fmtUSD(Number(p.market_value))}</td>
                  <td className={`text-right ${pnlClass(pl)}`}>{fmtUSD(pl, { signed: true })}</td>
                  <td className={`text-right ${pnlClass(plpc)}`}>{fmtPct(plpc, { signed: true })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
