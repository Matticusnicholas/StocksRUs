"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { KillSwitch } from "./kill-switch";
import { PanicButton } from "./panic-button";
import { Activity, Newspaper, LineChart, Settings as SettingsIcon } from "lucide-react";

const tabs = [
  { href: "/", label: "Dashboard", icon: Activity },
  { href: "/news", label: "News", icon: Newspaper },
  { href: "/trades", label: "Trades", icon: LineChart },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export function TopNav() {
  const path = usePathname();
  return (
    <nav className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="container mx-auto flex items-center justify-between px-4 h-14">
        <Link href="/" className="flex items-center gap-2 font-mono text-lg">
          <span className="neon-text font-bold tracking-wider">$$$</span>
          <span className="font-semibold">STOCKS<span className="text-gain">R</span>US</span>
          <span className="text-xs text-muted-foreground ml-2 hidden sm:inline">// tiered-AI paper rig</span>
        </Link>

        <div className="flex items-center gap-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = path === t.href;
            return (
              <Link
                key={t.href}
                href={t.href}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors",
                  active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50",
                )}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{t.label}</span>
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <PanicButton />
          <KillSwitch />
        </div>
      </div>
    </nav>
  );
}
