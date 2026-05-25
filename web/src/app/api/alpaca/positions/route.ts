import { NextResponse } from "next/server";
import { alpaca } from "@/lib/alpaca";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [positions, account, clock] = await Promise.all([alpaca.positions(), alpaca.account(), alpaca.clock()]);
    return NextResponse.json({
      ok: true,
      account: { cash: account.cash, equity: account.equity, buying_power: account.buying_power },
      positions,
      clock,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}
