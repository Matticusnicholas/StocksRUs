"use client";
import useSWR from "swr";
import { useState } from "react";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
  Cell,
} from "recharts";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type Point = {
  symbol: string;
  confidence: number;
  pl: number;
  plPct: number;
};

export function ConfidencePlChart() {
  const { data } = useSWR<{ points: Point[] }>(
    "/api/trades/confidence-pl",
    fetcher,
    { refreshInterval: 30_000 },
  );
  const [mode, setMode] = useState<"dollar" | "pct">("dollar");
  const points = data?.points ?? [];

  const dataKey = mode === "dollar" ? "pl" : "plPct";
  const fmt = mode === "dollar"
    ? (v: number) => `$${v.toFixed(2)}`
    : (v: number) => `${v.toFixed(2)}%`;

  return (
    <div>
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setMode("dollar")}
          className={`px-2 py-0.5 rounded text-xs font-mono border transition-colors ${
            mode === "dollar"
              ? "border-gain text-gain bg-gain/10"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          $ P&L
        </button>
        <button
          onClick={() => setMode("pct")}
          className={`px-2 py-0.5 rounded text-xs font-mono border transition-colors ${
            mode === "pct"
              ? "border-gain text-gain bg-gain/10"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          % return
        </button>
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
            <CartesianGrid stroke="#1a1a1a" strokeDasharray="3 3" />
            <XAxis
              dataKey="confidence"
              type="number"
              domain={[0.45, 1.0]}
              name="Confidence"
              stroke="#666"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }}
              tickFormatter={(v) => v.toFixed(2)}
              label={{
                value: "confidence",
                position: "insideBottom",
                offset: -2,
                style: { fontSize: 10, fontFamily: "JetBrains Mono", fill: "#666" },
              }}
            />
            <YAxis
              dataKey={dataKey}
              type="number"
              name="P&L"
              stroke="#666"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono" }}
              tickFormatter={fmt}
            />
            <ReferenceLine y={0} stroke="#333" strokeWidth={1} />
            <ReferenceLine x={0.7} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1} />
            <Tooltip
              contentStyle={{
                background: "#111",
                border: "1px solid #333",
                fontFamily: "JetBrains Mono",
                fontSize: 12,
              }}
              formatter={(value: number, name: string) => [
                name === "P&L" ? fmt(value) : value.toFixed(2),
                name,
              ]}
              labelFormatter={() => ""}
              content={({ payload }) => {
                if (!payload?.length) return null;
                const p = payload[0]?.payload as Point | undefined;
                if (!p) return null;
                return (
                  <div className="bg-[#111] border border-[#333] px-3 py-2 rounded text-xs font-mono">
                    <div className="font-semibold">{p.symbol}</div>
                    <div>conf: {p.confidence.toFixed(2)}</div>
                    <div className={p.pl >= 0 ? "text-[#00ff88]" : "text-[#ff4444]"}>
                      P&L: ${p.pl.toFixed(2)} ({p.plPct.toFixed(2)}%)
                    </div>
                  </div>
                );
              }}
            />
            <Scatter data={points} isAnimationActive={false}>
              {points.map((p, i) => (
                <Cell
                  key={i}
                  fill={p.pl >= 0 ? "#00ff88" : "#ff4444"}
                  fillOpacity={0.7}
                  r={Math.min(8, Math.max(3, Math.abs(p.pl) / 10))}
                />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="flex justify-between text-[10px] font-mono text-muted-foreground mt-1 px-1">
        <span>{points.length} completed trades</span>
        <span className="text-amber-500">— max confidence cutoff (0.70)</span>
      </div>
    </div>
  );
}
