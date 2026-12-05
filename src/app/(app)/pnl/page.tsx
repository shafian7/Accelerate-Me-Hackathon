import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CoveragePanel } from "@/components/CoveragePanel";
import { GROUP_LABELS } from "@/lib/costModel";
import { loadPnl } from "@/lib/foundry";
import { gbp, pct } from "@/lib/format";
import type { Basis, Kpi, Pnl, PnlLine } from "@/lib/pnl";

export const metadata = { title: "Profit & loss — ProfitLens" };

export default function PnlPage() {
  return (
    <Suspense fallback={<div className="card text-stone-500">Building your profit &amp; loss…</div>}>
      <PnlView />
    </Suspense>
  );
}

const BASIS: Record<Basis, { label: string; cls: string; tip: string }> = {
  measured: { label: "Your data", cls: "bg-emerald-100 text-emerald-800", tip: "Straight from a file you uploaded" },
  derived: { label: "Worked out", cls: "bg-sky-100 text-sky-800", tip: "Calculated from your data using UK rules (e.g. employer NI from the rota)" },
  estimated: { label: "Estimate", cls: "bg-amber-100 text-amber-800", tip: "A typical figure for your type of venue, until you upload the real one" },
};

async function PnlView() {
  await connection();
  const { ws, pnl } = await loadPnl();
  if (!pnl.hasData) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-semibold">No data yet</h1>
        <p className="text-stone-600">Import your till export and any bills, rota or bank statement to build a full profit &amp; loss.</p>
        <div className="flex gap-2"><Link className="btn" href="/upload">Import files</Link><Link className="btn-ghost" href="/try/curry" prefetch={false}>See a demo</Link></div>
      </div>
    );
  }
  const t = pnl.totals;
  const sales = pnl.revenue.netSales;
  const byGroup = (g: string) => pnl.lines.filter((l) => l.group === g);
  const opGroups = pnl.groups.filter((g) => g.id !== "cogs" && g.id !== "labour" && g.id !== "finance");

  return (
    <div className="space-y-8">
      <section>
        <p className="label">Profit &amp; loss · average month</p>
        <h1 className="text-2xl font-semibold tracking-tight">{ws.settings.businessName}</h1>
        <p className="text-sm text-stone-600">From {pnl.period.from} to {pnl.period.to} ({pnl.period.days} days), scaled to a month. Every line says where it came from.</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">{(Object.keys(BASIS) as Basis[]).map((b) => <span key={b} className={`pill ${BASIS[b].cls}`} title={BASIS[b].tip}>{BASIS[b].label}: {BASIS[b].tip.toLowerCase()}</span>)}</div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Net sales (ex VAT)" value={gbp(sales)} />
        <Tile label="Gross profit" value={gbp(t.grossProfit)} sub={pct(t.grossMarginPct, 1)} />
        <Tile label="Prime cost" value={pct(t.primeCostPct)} sub={`${gbp(t.primeCost)} · aim ≤ 65%`} bad={(t.primeCostPct ?? 0) > 0.65} />
        <Tile label="EBITDA" value={gbp(t.ebitda)} sub={pct(t.ebitdaPct, 1)} bad={t.ebitda < 0} />
        <Tile label="Net profit" value={gbp(t.netProfit)} sub={pct(t.netMarginPct, 1)} bad={t.netProfit < 0} />
        <Tile label="After paying you" value={t.trueProfit === null ? "—" : gbp(t.trueProfit)} sub={t.trueProfit === null ? "set your hours on Actions" : "owner hours at NLW"} bad={(t.trueProfit ?? 0) < 0} />
      </section>

      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th className="px-5 py-3 font-medium">Line</th>
              <th className="px-3 py-3 text-right font-medium">£ / month</th>
              <th className="px-3 py-3 text-right font-medium">% sales</th>
              <th className="px-5 py-3 font-medium">Source</th>
            </tr>
          </thead>
          <tbody>
            <Head label="Sales" />
            {pnl.revenue.byChannel.map((c) => <Row key={c.channel} label={c.channel} value={c.monthly} sales={sales} indent />)}
            {pnl.revenue.refunds > 0 && <Row label="Refunds (already taken off)" value={-pnl.revenue.refunds} sales={sales} indent muted />}
            <Total label="Net sales" value={sales} sales={sales} />

            <Head label={GROUP_LABELS.cogs} />
            {byGroup("cogs").map((l, i) => <LineRow key={l.id + i} l={l} />)}
            <Total label="Gross profit" value={t.grossProfit} sales={sales} />

            <Head label={GROUP_LABELS.labour} id="people" />
            {byGroup("labour").map((l, i) => <LineRow key={l.id + i} l={l} />)}
            <Total label="Prime cost (stock + people)" value={t.primeCost} sales={sales} muted />

            {opGroups.map((g) => (
              <GroupRows key={g.id} label={g.label} lines={byGroup(g.id)} />
            ))}
            <Total label="EBITDA (profit before finance)" value={t.ebitda} sales={sales} />

            <GroupRows label={GROUP_LABELS.finance} lines={byGroup("finance")} />
            <Total label="Net profit" value={t.netProfit} sales={sales} strong />
            {t.trueProfit !== null && <Total label="…after paying the owner's hours at the National Living Wage" value={t.trueProfit} sales={sales} muted />}
          </tbody>
        </table>
      </section>

      {pnl.checks.length > 0 && (
        <section className="card border-amber-300 bg-amber-50/60 space-y-2">
          <h2 className="font-semibold">Worth a look</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">{pnl.checks.map((c) => <li key={c}>{c}</li>)}</ul>
        </section>
      )}

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="card space-y-3" id="hidden">
          <h2 className="font-semibold">Costs that don&apos;t show on a bill</h2>
          {pnl.hidden.length === 0 ? <p className="text-sm text-stone-500">Nothing found yet. Stock takes, bookings and recipes reveal these.</p> : (
            <ul className="space-y-3 text-sm">
              {pnl.hidden.map((h) => (
                <li key={h.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{h.label} <span className={`pill ml-1 ${BASIS[h.basis].cls}`}>{BASIS[h.basis].label}</span></span>
                    <span className="whitespace-nowrap font-semibold">{h.monthly > 0 ? `${gbp(h.monthly)}/mo` : "—"}</span>
                  </div>
                  <p className="text-stone-600">{h.detail}</p>
                  {h.inside && <p className="text-xs text-stone-500">Already inside “{h.inside}” above, so not counted twice.</p>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-stone-500">Theft, over-portioning and lost sales are inferred from gaps between figures — never asserted.</p>
        </div>
        <div className="card space-y-3">
          <h2 className="font-semibold">Key numbers</h2>
          <ul className="divide-y divide-stone-100 text-sm">{pnl.kpis.map((k) => <KpiRow key={k.id} k={k} />)}</ul>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <LabourCard pnl={pnl} />
        {pnl.unsorted.length > 0 ? (
          <div className="card space-y-3">
            <h2 className="font-semibold">Bank lines we couldn&apos;t sort</h2>
            <p className="text-sm text-stone-600">Counted under “Other”. Rename them in your accounts software (or tell us) and they&apos;ll land in the right line.</p>
            <ul className="divide-y divide-stone-100 text-sm">
              {pnl.unsorted.slice(0, 12).map((u) => <li key={u.description} className="flex justify-between gap-3 py-1.5"><span className="truncate">{u.description} <span className="text-stone-400">×{u.count}</span></span><span className="whitespace-nowrap">{gbp(u.monthly)}/mo</span></li>)}
            </ul>
          </div>
        ) : <CoveragePanel coverage={pnl.coverage} />}
      </section>
      {pnl.unsorted.length > 0 && <CoveragePanel coverage={pnl.coverage} />}
    </div>
  );
}

function LabourCard({ pnl }: { pnl: Pnl }) {
  const l = pnl.labour;
  const r = pnl.ukRules;
  const scale = l.total ? l.monthly / l.total : 0;
  return (
    <div className="card space-y-3">
      <h2 className="font-semibold">What your team really costs</h2>
      <p className="text-sm text-stone-600">{l.basis === "payroll" ? "From your payroll report." : `Worked out from the rota (${l.people} people) using ${r.taxYear} UK rules.`}</p>
      <ul className="divide-y divide-stone-100 text-sm">
        <LRow label="Pay for hours worked" v={l.wages * scale} />
        <LRow label={`Holiday pay accrued (${(r.holidayAccrual * 100).toFixed(2)}%)`} v={l.holiday * scale} />
        <LRow label={`Employer NI (${r.employerNiRate * 100}% above £${r.secondaryThresholdWeekly}/week)`} v={l.employerNi * scale} />
        {l.employmentAllowance > 0 && <LRow label="Employment Allowance" v={-l.employmentAllowance * scale} />}
        <LRow label={`Workplace pension (${r.pensionEmployerRate * 100}% of qualifying pay)`} v={l.pension * scale} />
        <li className="flex justify-between py-1.5 font-semibold"><span>Total a month</span><span>{gbp(l.monthly)}</span></li>
      </ul>
      {l.belowNlw > 0 && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{l.belowNlw} shifts are paid below the National Living Wage (£{r.nationalLivingWage}). Check ages and apprenticeships — otherwise it&apos;s a legal risk.</p>}
      <p className="text-xs text-stone-500">Rates: {r.sources.map((s, i) => <span key={s.url}>{i > 0 && " · "}<a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.label.replace(/^GOV\.UK – /, "")}</a></span>)}</p>
    </div>
  );
}

const LRow = ({ label, v }: { label: string; v: number }) => <li className="flex justify-between gap-3 py-1.5"><span>{label}</span><span>{gbp(v)}</span></li>;

function KpiRow({ k }: { k: Kpi }) {
  const v = k.value === null ? "—" : k.unit === "gbp" ? (Math.abs(k.value) < 100 ? `£${k.value.toFixed(2)}` : gbp(k.value)) : k.unit === "pct" ? pct(k.value, 1) : k.unit === "x" ? `${k.value.toFixed(1)}×` : Math.round(k.value).toLocaleString("en-GB");
  return (
    <li className="flex items-start justify-between gap-3 py-2" title={k.hint}>
      <span>
        {k.label}
        <span className="block text-xs text-stone-500">{k.hint}{k.target ? ` · ${k.target}` : ""}</span>
      </span>
      <span className={`whitespace-nowrap font-semibold ${k.good === false ? "text-red-700" : k.good ? "text-emerald-800" : ""}`}>{v}</span>
    </li>
  );
}

function Tile({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${bad ? "text-red-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

const Head = ({ label, id }: { label: string; id?: string }) => (
  <tr id={id}><td colSpan={4} className="bg-stone-50 px-5 pt-4 pb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</td></tr>
);

function GroupRows({ label, lines }: { label: string; lines: PnlLine[] }) {
  if (!lines.length) return null;
  return (
    <>
      <Head label={label} />
      {lines.map((l, i) => <LineRow key={l.id + i} l={l} />)}
    </>
  );
}

function LineRow({ l }: { l: PnlLine }) {
  return (
    <tr className="border-b border-stone-100 align-top">
      <td className="px-5 py-2 pl-8">
        {l.label}
        {l.flag && <span className="block text-xs text-red-700">{l.flag}</span>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{gbp(l.monthly)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-stone-600">{pct(l.pctSales, 1)}</td>
      <td className="px-5 py-2"><span className={`pill ${BASIS[l.basis].cls}`}>{BASIS[l.basis].label}</span> <span className="text-xs text-stone-500">{l.source}</span></td>
    </tr>
  );
}

function Row({ label, value, sales, indent, muted }: { label: string; value: number; sales: number; indent?: boolean; muted?: boolean }) {
  return (
    <tr className={`border-b border-stone-100 ${muted ? "text-stone-500" : ""}`}>
      <td className={`px-5 py-2 ${indent ? "pl-8" : ""}`}>{label}</td>
      <td className="px-3 py-2 text-right tabular-nums">{gbp(value)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-stone-600">{sales ? pct(value / sales, 1) : "—"}</td>
      <td />
    </tr>
  );
}

function Total({ label, value, sales, strong, muted }: { label: string; value: number; sales: number; strong?: boolean; muted?: boolean }) {
  return (
    <tr className={`border-b border-stone-200 ${strong ? "bg-brand-soft text-base font-bold" : muted ? "text-stone-600" : "font-semibold"}`}>
      <td className="px-5 py-2.5">{label}</td>
      <td className={`px-3 py-2.5 text-right tabular-nums ${value < 0 ? "text-red-700" : ""}`}>{gbp(value)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{sales ? pct(value / sales, 1) : "—"}</td>
      <td />
    </tr>
  );
}
