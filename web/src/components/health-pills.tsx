"use client";
import useSWR from "swr";
import { Badge } from "@/components/ui/badge";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function HealthPills() {
  const { data } = useSWR<{ ok: boolean; services: Record<string, boolean> }>("/api/health", fetcher, {
    refreshInterval: 10_000,
  });
  const svc = data?.services ?? {};
  const items = [
    { k: "db", label: "DB" },
    { k: "ollama", label: "Ollama" },
    { k: "sidecar", label: "Sidecar" },
    { k: "alpaca", label: "Alpaca" },
    { k: "openrouter", label: "OpenRouter" },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((it) => (
        <Badge key={it.k} variant={svc[it.k] ? "gain" : "loss"} className="text-[10px] uppercase">
          <span className="mr-1">●</span>
          {it.label}
        </Badge>
      ))}
    </div>
  );
}
