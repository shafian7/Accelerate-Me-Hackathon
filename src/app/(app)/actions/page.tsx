import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionList } from "@/components/ActionList";
import { CoveragePanel } from "@/components/CoveragePanel";
import { VenueForm } from "@/components/VenueForm";
import { loadActions } from "@/lib/foundry";
import { gbp, pct } from "@/lib/format";
import { activeDemo } from "@/lib/store";
import { NATION_LABELS } from "@/lib/venue";

export const metadata = { title: "Action plan — ProfitLens" };

export default function ActionsPage() {
  return (
    <Suspense fallback={<div className="card text-stone-500">Working out what to do this week…</div>}>
      <ActionsView />
    </Suspense>
  );
}

async function ActionsView() {
  await connection();
  const [{ ws, pnl, actions, state, inflation, forecast }, demo] = await Promise.all([loadActions(), activeDemo()]);
  const venue = ws.settings.venue ?? {};
  if (!pnl.hasData) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-semibold">No data yet</h1>
        <p className="text-stone-600">Drop in your till export, rota, invoices and bank statement — the action plan builds itself from them.</p>
        <div className="flex gap-2"><Link className="btn" href="/upload">Import files</Link><Link className="btn-ghost" href="/try/curry" prefetch={false}>See a demo</Link></div>
      </div>
    );
  }
  const t = pnl.totals;
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">This week&apos;s action plan</p>
          <h1 className="text-2xl font-semibold tracking-tight">{ws.settings.businessName}</h1>
          <p className="text-sm text-stone-600">
            Ranked by money a month. {venue.district ? `${venue.district}, ${NATION_LABELS[venue.nation ?? "england"]}` : "Location not set (using Manchester weather & England holidays)"} · data {pnl.period.from} → {pnl.period.to}
          </p>
        </div>
        <div className="flex gap-6 text-right">
          <Stat label="Net profit / month" value={gbp(t.netProfit)} sub={pct(t.netMarginPct, 1) + " of sales"} bad={t.netProfit < 0} />
          <Stat label="Prime cost" value={pct(t.primeCostPct)} sub="target ≤ 60–65%" bad={(t.primeCostPct ?? 0) > 0.65} />
          {t.trueProfit !== null && <Stat label="After paying you" value={gbp(t.trueProfit)} sub="owner hours at NLW" bad={t.trueProfit < 0} />}
        </div>
      </section>

      <ActionList actions={actions} initial={state} readOnly={Boolean(demo)} />

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="card space-y-3">
          <h2 className="font-semibold">What the market is doing</h2>
          {inflation.length ? (
            <ul className="space-y-2 text-sm">
              {inflation.map((s) => (
                <li key={s.id} className="flex items-baseline justify-between gap-3">
                  <a className="link" href={s.url} target="_blank" rel="noreferrer">{s.label}</a>
                  <span className="whitespace-nowrap font-semibold">{pct(s.latest, 1)} a year <span className="font-normal text-stone-500">({s.month})</span></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-stone-500">ONS inflation figures couldn&apos;t be reached just now.</p>}
          {forecast?.ok && forecast.drivers.length > 0 && (
            <p className="text-sm text-stone-600">What moves your sales most: {forecast.drivers.slice(0, 4).map((d) => d.label).join(", ")}. <Link href="/forecast" className="link">Forecast →</Link></p>
          )}
          <p className="text-xs text-stone-500">Source: Office for National Statistics, consumer price inflation (CPI), annual rate. Weather: Open-Meteo. Bank holidays: GOV.UK.</p>
        </div>
        <CoveragePanel coverage={pnl.coverage} />
      </section>

      <section className="card space-y-3" id="venue">
        <h2 className="font-semibold">Your venue</h2>
        <VenueForm venue={venue} readOnly={Boolean(demo)} />
      </section>
    </div>
  );
}

function Stat({ label, value, sub, bad }: { label: string; value: string; sub: string; bad?: boolean }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className={`text-xl font-semibold ${bad ? "text-red-700" : ""}`}>{value}</div>
      <div className="text-xs text-stone-500">{sub}</div>
    </div>
  );
}
