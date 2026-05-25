"use client";
import useSWR from "swr";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function KillSwitch() {
  const { data, mutate } = useSWR<{ settings: { kill_switch: boolean } }>("/api/settings", fetcher, { refreshInterval: 5000 });
  const [pending, setPending] = useState(false);
  const live = data?.settings.kill_switch ?? true;

  async function toggle() {
    setPending(true);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: { kill_switch: !live } }),
    });
    await mutate();
    setPending(false);
  }

  return (
    <button
      onClick={toggle}
      disabled={pending}
      className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border hover:bg-secondary/50 transition-colors"
      title={live ? "Trading paused. Click to ARM (resume auto-execute)." : "Auto-trading ON. Click to PAUSE new orders. (Existing exits / hard stops still fire.)"}
    >
      <Switch checked={!live} disabled={pending} />
      <Badge variant={live ? "loss" : "gain"} className={live ? "" : "animate-pulse-neon"}>
        {live ? "FROZEN" : "ARMED"}
      </Badge>
    </button>
  );
}
