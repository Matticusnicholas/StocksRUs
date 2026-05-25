"use client";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function PanicButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<null | {
    attempted: number;
    closed: number;
    errors: { symbol: string; error: string }[];
  }>(null);

  async function fire() {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/positions/close-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "manual_panic_button" }),
      });
      const data = await res.json();
      setResult(data);
    } catch (e) {
      setResult({ attempted: -1, closed: -1, errors: [{ symbol: "_", error: (e as Error).message }] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          setResult(null);
        }}
        title="Close every open position immediately"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-loss text-loss hover:bg-loss/10 transition-colors text-xs font-mono uppercase"
      >
        <AlertTriangle className="h-3.5 w-3.5" />
        Panic
      </button>

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-mono text-loss flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              Panic close all positions
            </DialogTitle>
            <DialogDescription>
              Submits market orders to close every open Alpaca position immediately. Bypasses the kill switch. There is no undo.
            </DialogDescription>
          </DialogHeader>

          {!result && (
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={fire} disabled={busy}>
                {busy ? "Closing…" : "Close everything"}
              </Button>
            </div>
          )}

          {result && (
            <div className="font-mono text-sm space-y-2">
              <div>
                attempted: <span className="text-foreground">{result.attempted}</span>
              </div>
              <div>
                closed: <span className="text-gain">{result.closed}</span>
              </div>
              {result.errors.length > 0 && (
                <div>
                  <div className="text-loss">errors:</div>
                  <ul className="text-xs pl-4">
                    {result.errors.map((e, i) => (
                      <li key={i}>
                        {e.symbol}: {e.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex justify-end pt-2">
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Done
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
