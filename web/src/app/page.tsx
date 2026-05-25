import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EquityChart } from "@/components/equity-chart";
import { ConfidencePlChart } from "@/components/confidence-pl-chart";
import { PositionsTable } from "@/components/positions-table";
import { HealthPills } from "@/components/health-pills";

export default function Dashboard() {
  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-tight">
            <span className="text-muted-foreground">{">"}</span> dashboard
            <span className="animate-ticker-blink text-gain ml-1">_</span>
          </h1>
          <p className="text-muted-foreground text-sm font-mono">
            paper money. junior triages, senior decides, robot trades. apes together strong.
          </p>
        </div>
        <HealthPills />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="font-mono text-base text-muted-foreground">equity curve</CardTitle>
          </CardHeader>
          <CardContent>
            <EquityChart />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="font-mono text-base text-muted-foreground">positions</CardTitle>
          </CardHeader>
          <CardContent>
            <PositionsTable />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="font-mono text-base text-muted-foreground">confidence vs P&L</CardTitle>
        </CardHeader>
        <CardContent>
          <ConfidencePlChart />
        </CardContent>
      </Card>
    </div>
  );
}
