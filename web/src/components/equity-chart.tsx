"use client";
import useSWR from "swr";
import { useState } from "react";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type PctPoint = { t: number; pct: number };
type EquityData = {
  points: { t: number; equity: number }[];
  portfolioPct: PctPoint[];
  btcPct: PctPoint[];
  spyPct: PctPoint[];
};

function mergeByTime(portfolio: PctPoint[], btc: PctPoint[], spy: PctPoint[]) {
  const map = new Map<number, { t: number; portfolio?: number; btc?: number; spy?: number }>();
  for (const p of portfolio) {
    const key = Math.round(p.t / 60000) * 60000;
    const existing = map.get(key) ?? { t: key };
    existing.portfolio = p.pct;
    map.set(key, existing);
  }
  for (const p of btc) {
    const key = Math.round(p.t / 60000) * 60000;
    const existing = map.get(key) ?? { t: key };
    existing.btc = p.pct;
    map.set(key, existing);
  }
  for (const p of spy) {
    const key = Math.round(p.t / 60000) * 60000;
    const existing = map.get(key) ?? { t: key };
    existing.spy = p.pct;
    map.set(key, existing);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

export function EquityChart() {
  const { data } = useSWR<EquityData>("/api/equity", fetcher, { refreshInterval: 30_000 });
  const [mode, setMode] = useState<"dollar" | "benchmark">("dollar");
  const points = data?.points ?? [];

  const benchmarkData = data
    ? mergeByTime(data.portfolioPct ?? [], data.btcPct ?? [], data.spyPct ?? [])
    : [];

  return (
    <div>
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setMode("dollar")}
          className={`px-2 py-0.5 rounded text-xs font-mono border transition-colors ${
            mode === "dollar" ? "border-gain text-gain bg-gain/10" : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          $ equity
        </button>
        <button
          onClick={() => setMode("benchmark")}
          className={`px-2 py-0.5 rounded text-xs font-mono border transition-colors ${
            mode === "benchmark" ? "border-gain text-gain bg-gain/10" : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          vs BTC / SPY
        </button>
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {mode === "dollar" ? (
            <LineChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
              <CartesianGrid stroke="#1a1a1a" strokeDasharray="3 3" />
              <XAxis
                dataKey="t"
                tickFormatter={(v) => new Date(v).toLocaleDateString()}
                stroke="#666"
                tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }}
              />
              <YAxis stroke="#666" tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={{ background: "#111", border: "1px solid #333", fontFamily: "JetBrains Mono", fontSize: 12 }}
                labelFormatter={(v) => new Date(v).toLocaleString()}
                formatter={(value: number) => [`$${Number(value).toLocaleString()}`, "equity"]}
              />
              <Line type="monotone" dataKey="equity" stroke="#00ff88" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          ) : (
            <LineChart data={benchmarkData} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
              <CartesianGrid stroke="#1a1a1a" strokeDasharray="3 3" />
              <XAxis
                dataKey="t"
                tickFormatter={(v) => new Date(v).toLocaleDateString()}
                stroke="#666"
                tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }}
              />
              <YAxis
                stroke="#666"
                tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }}
                tickFormatter={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`}
                domain={["auto", "auto"]}
              />
              <Tooltip
                contentStyle={{ background: "#111", border: "1px solid #333", fontFamily: "JetBrains Mono", fontSize: 12 }}
                labelFormatter={(v) => new Date(v).toLocaleString()}
                formatter={(value: number, name: string) => [
                  `${value > 0 ? "+" : ""}${Number(value).toFixed(2)}%`,
                  name === "portfolio" ? "Portfolio" : name === "btc" ? "BTC" : "SPY",
                ]}
              />
              <Legend
                formatter={(value) => (value === "portfolio" ? "Portfolio" : value === "btc" ? "BTC" : "SPY")}
                wrapperStyle={{ fontFamily: "JetBrains Mono", fontSize: 11 }}
              />
              <Line type="monotone" dataKey="portfolio" stroke="#00ff88" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
              <Line type="monotone" dataKey="btc" stroke="#f7931a" strokeWidth={1.5} dot={false} isAnimationActive={false} strokeDasharray="4 2" connectNulls />
              <Line type="monotone" dataKey="spy" stroke="#6366f1" strokeWidth={1.5} dot={false} isAnimationActive={false} strokeDasharray="4 2" connectNulls />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
