import { NextResponse } from "next/server";
import { computeInsights } from "@/lib/analytics";
import { compareLatestWeek, weeklyFigures } from "@/lib/status";
import { loadHistory, overridesFor, readWorkspace } from "@/lib/store";

/** The four headline figures shown when hovering "Insights" in the sidebar. */
export async function GET() {
  const ws = await readWorkspace();
  const { data } = await loadHistory(ws.datasets);
  const ins = computeInsights(data, ws.settings.businessType, overridesFor(ws));
  if (!ins.hasData) return NextResponse.json({ hasData: false });

  const cmp = compareLatestWeek(weeklyFigures(data, ins));
  const change = (now: number | null, before: number | null | undefined) => (now !== null && before ? now / before - 1 : null);
  const topLeak = [...ins.leaks].sort((a, b) => b.monthly - a.monthly)[0];

  return NextResponse.json({
    hasData: true,
    week: cmp ? { start: cmp.latest.start, end: cmp.latest.end } : null,
    sales: cmp ? { value: cmp.latest.sales, change: change(cmp.latest.sales, cmp.previous?.sales) } : { value: ins.kpis.avgWeeklySales, change: null },
    wagesPct: cmp ? { value: cmp.latest.wagesPct, change: cmp.previous?.wagesPct != null && cmp.latest.wagesPct != null ? cmp.latest.wagesPct - cmp.previous.wagesPct : null } : { value: ins.kpis.labourPct, change: null },
    profit: cmp ? { value: cmp.latest.profit, change: change(cmp.latest.profit, cmp.previous?.profit) } : { value: null, change: null },
    leaking: { monthly: ins.totalLeakMonthly, top: topLeak?.title ?? null },
  });
}
