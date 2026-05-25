"use client";
import useSWR from "swr";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type Settings = {
  kill_switch: boolean;
  per_trade_pct: number;
  max_hold_hours: number;
  max_positions: number;
  min_confidence: number;
  max_confidence: number;
  allowlist: string[];
  senior_threshold: number;
  senior_model: "grok-4.3" | "grok-4.20";
  allow_extended: boolean;
  inverse_wsb: boolean;
};

export default function SettingsPage() {
  const { data, mutate } = useSWR<{ settings: Settings; watchlist: { symbol: string; enabled: boolean }[]; masterMd: string }>(
    "/api/settings",
    fetcher,
  );
  const [s, setS] = useState<Settings | null>(null);
  const [watchlist, setWatchlist] = useState("");
  const [allowlist, setAllowlist] = useState("");
  const [masterMd, setMasterMd] = useState("");
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (data?.settings && !s) setS(data.settings);
    if (data?.watchlist && !watchlist) setWatchlist(data.watchlist.map((w) => w.symbol).join(", "));
    if (data?.settings && !allowlist) setAllowlist((data.settings.allowlist ?? []).join(", "));
    if (data?.masterMd && !masterMd) setMasterMd(data.masterMd);
  }, [data, s, watchlist, allowlist, masterMd]);

  if (!s) return <div className="text-muted-foreground">Loading…</div>;

  async function save(section: string, payload: object) {
    setSavingSection(section);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await mutate();
    setSavingSection(null);
    setToast(`Saved: ${section}`);
    setTimeout(() => setToast(null), 1800);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-mono tracking-tight">
          <span className="text-muted-foreground">{">"}</span> settings
          <span className="animate-ticker-blink text-gain ml-1">_</span>
        </h1>
        <p className="text-sm text-muted-foreground font-mono">
          guardrails, watchlist, model selection, and the master TA reference doc.
        </p>
      </div>

      {toast && (
        <div className="fixed top-20 right-6 z-50 bg-gain/20 text-gain border border-gain px-4 py-2 rounded-md font-mono text-sm">
          {toast}
        </div>
      )}

      <Tabs defaultValue="guardrails" className="space-y-4">
        <TabsList>
          <TabsTrigger value="guardrails">Guardrails</TabsTrigger>
          <TabsTrigger value="watchlist">Watchlist</TabsTrigger>
          <TabsTrigger value="model">Model</TabsTrigger>
          <TabsTrigger value="master">master.md</TabsTrigger>
        </TabsList>

        <TabsContent value="guardrails">
          <Card>
            <CardHeader>
              <CardTitle className="font-mono">Risk controls</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between border border-border rounded-md p-4 bg-secondary/30">
                <div>
                  <Label className="text-base text-foreground">Kill switch</Label>
                  <p className="text-xs text-muted-foreground">When ON, no trades execute. Tickets still get blocked + logged.</p>
                </div>
                <Switch checked={!s.kill_switch} onCheckedChange={(v) => setS({ ...s, kill_switch: !v })} />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label>Per-trade % of equity (0–1)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={s.per_trade_pct}
                    onChange={(e) => setS({ ...s, per_trade_pct: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max hold time (hours, 0 = no limit)</Label>
                  <Input
                    type="number"
                    step="1"
                    min="0"
                    value={s.max_hold_hours}
                    onChange={(e) => setS({ ...s, max_hold_hours: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max open positions</Label>
                  <Input
                    type="number"
                    value={s.max_positions}
                    onChange={(e) => setS({ ...s, max_positions: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Min confidence (0-1)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={s.min_confidence}
                    onChange={(e) => setS({ ...s, min_confidence: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max confidence (0-1)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={s.max_confidence}
                    onChange={(e) => setS({ ...s, max_confidence: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Senior escalation threshold (junior score)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={s.senior_threshold}
                    onChange={(e) => setS({ ...s, senior_threshold: Number(e.target.value) })}
                  />
                </div>
                <div className="flex items-end justify-between border border-border rounded-md px-3 py-2">
                  <Label>Allow extended hours</Label>
                  <Switch checked={s.allow_extended} onCheckedChange={(v) => setS({ ...s, allow_extended: v })} />
                </div>
                <div className="flex items-end justify-between border border-border rounded-md px-3 py-2">
                  <Label>Inverse WSB mode</Label>
                  <Switch checked={s.inverse_wsb} onCheckedChange={(v) => setS({ ...s, inverse_wsb: v })} />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Allowlist (comma-separated tickers, empty = any)</Label>
                <Input value={allowlist} onChange={(e) => setAllowlist(e.target.value)} placeholder="SPY, AAPL, NVDA" />
              </div>

              <Button
                onClick={() => {
                  const parsed = allowlist.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
                  save("guardrails", { settings: { ...s, allowlist: parsed } });
                }}
                disabled={savingSection === "guardrails"}
              >
                Save guardrails
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="watchlist">
          <Card>
            <CardHeader>
              <CardTitle className="font-mono">Watchlist</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Tickers polled every minute. Finnhub free tier supports ~50 symbols at 60s cadence.
              </p>
              <Textarea
                value={watchlist}
                onChange={(e) => setWatchlist(e.target.value)}
                rows={4}
                placeholder="SPY, QQQ, AAPL, NVDA, TSLA, AMD, MSFT"
              />
              <Button
                onClick={() => {
                  const list = watchlist.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
                  save("watchlist", { watchlist: list });
                }}
                disabled={savingSection === "watchlist"}
              >
                Save watchlist
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="model">
          <Card>
            <CardHeader>
              <CardTitle className="font-mono">Senior model</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <RadioGroup
                value={s.senior_model}
                onValueChange={(v) => setS({ ...s, senior_model: v as "grok-4.3" | "grok-4.20" })}
              >
                <div className="flex items-center space-x-2 border border-border rounded-md p-3">
                  <RadioGroupItem value="grok-4.3" id="grok-4.3" />
                  <Label htmlFor="grok-4.3" className="cursor-pointer">
                    <div className="text-foreground">grok-4.3</div>
                    <div className="text-xs text-muted-foreground">$1.25 / $2.50 per 1M tok. 1M ctx. Recommended default.</div>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 border border-border rounded-md p-3">
                  <RadioGroupItem value="grok-4.20" id="grok-4.20" />
                  <Label htmlFor="grok-4.20" className="cursor-pointer">
                    <div className="text-foreground">grok-4.20</div>
                    <div className="text-xs text-muted-foreground">Same price as 4.3, 2M ctx. Use if master.md grows huge.</div>
                  </Label>
                </div>
              </RadioGroup>
              <Button
                onClick={() => save("model", { settings: { senior_model: s.senior_model } })}
                disabled={savingSection === "model"}
              >
                Save model choice
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="master">
          <Card>
            <CardHeader>
              <CardTitle className="font-mono">master.md (TA reference)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                This file is fed verbatim into every senior LLM prompt. Edit carefully — the trader follows these rules.
              </p>
              <Textarea
                value={masterMd}
                onChange={(e) => setMasterMd(e.target.value)}
                rows={24}
                className="font-mono text-xs"
              />
              <Button onClick={() => save("master.md", { masterMd })} disabled={savingSection === "master.md"}>
                Save master.md
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
