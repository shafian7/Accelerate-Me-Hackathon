import type { DemoResult } from "@/lib/demo";
import { DEMOS } from "@/lib/demo";
import { gbp, pct } from "@/lib/format";

/** A product "screenshot" drawn from a demo's real figures, framed like a laptop screen. */
export function DashboardMock({ d, compact = false }: { d: DemoResult; compact?: boolean }) {
  const k = d.insights.kpis;
  const leaks = [...d.insights.leaks].filter((l) => !l.summary).sort((a, b) => b.monthly - a.monthly).slice(0, compact ? 2 : 3);
  return (
    <div className="rounded-2xl bg-ink p-2.5 shadow-2xl ring-1 ring-black/10" aria-hidden>
      <div className="flex items-center gap-1.5 px-2 pb-2">
        <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-brand" />
        <span className="ml-3 truncate text-[11px] text-stone-400">ProfitLens · {DEMOS[d.id].name}</span>
      </div>
      <div className="space-y-2.5 rounded-xl bg-[#fafaf7] p-3 text-ink">
        <div className="grid grid-cols-3 gap-2">
          {[
            ["Net sales", gbp(k.netSales)],
            ["Profit", gbp(k.profit)],
            ["Wages", k.labour > 0 ? pct(k.labourPct) : "—"],
          ].map(([l, v]) => (
            <div key={l} className="rounded-lg border border-stone-200 bg-white px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wide text-stone-500">{l}</div>
              <div className="text-sm font-semibold tabular-nums">{v}</div>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-semibold">Where money is leaking</span>
            <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold tabular-nums">{gbp(d.insights.totalLeakMonthly)}/mo</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {leaks.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 border-t border-stone-100 pt-1 text-[10px]">
                <span className="truncate text-stone-700">{l.title}</span>
                <span className="shrink-0 font-semibold text-red-700 tabular-nums">{gbp(l.monthly)}</span>
              </li>
            ))}
          </ul>
        </div>
        {!compact && d.forecast.ok && <MiniForecast d={d} />}
      </div>
    </div>
  );
}

function MiniForecast({ d }: { d: DemoResult }) {
  const days = d.forecast.days.slice(0, 14);
  const max = Math.max(...days.map((x) => x.p90)) || 1;
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-2.5">
      <div className="text-[11px] font-semibold">Next 14 days · forecast</div>
      <div className="mt-2 flex h-14 items-end gap-1">
        {days.map((x) => (
          <div key={x.date} className="flex-1 rounded-t-[3px] bg-ink/85" style={{ height: `${Math.max(4, (x.p50 / max) * 100)}%` }} />
        ))}
      </div>
    </div>
  );
}
