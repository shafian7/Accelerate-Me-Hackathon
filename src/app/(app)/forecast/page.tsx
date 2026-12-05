import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { aiEnabled } from "@/lib/ai";
import { MODEL_LABELS, type ForecastDay } from "@/lib/forecast/engine";
import { runForecast, type ForecastCheck } from "@/lib/forecast/run";
import type { StaffingDay, StaffingPlan } from "@/lib/forecast/staffing";
import { OwnerEvents, PlanAhead } from "@/components/ForecastControls";

export const metadata = { title: "Forecast & staffing — TrueMargin" };

const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
const pct = (n: number | null) => (n === null ? "—" : `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`);
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
const dateLabel = (d: string, dow: number) => `${DOW[dow]} ${+d.slice(8)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+d.slice(5, 7) - 1]}`;

export default function ForecastPage(props: PageProps<"/forecast">) {
  return (
    <Suspense fallback={<div className="card text-stone-500">Training the demand model on your sales history…</div>}>
      <ForecastView searchParams={props.searchParams} />
    </Suspense>
  );
}

async function ForecastView({ searchParams }: { searchParams: PageProps<"/forecast">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const start = typeof sp.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.start) ? sp.start : undefined;
  const { ws, bench, forecast: f, staffing, check, defaultStart } = await runForecast(start);
  const today = new Date().toISOString().slice(0, 10);

  if (!f.ok) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-semibold">Forecast & staffing</h1>
        <p className="text-stone-600">{f.reason ?? "Import your till sales to get a demand forecast."}</p>
        <div className="flex gap-2"><Link className="btn" href="/upload">Import a CSV</Link><Link className="btn-ghost" href="/try/curry" prefetch={false}>Load the curry house demo</Link></div>
      </div>
    );
  }

  const days = f.days;
  const first = days[0]?.date ?? today;
  const total = days.reduce((a, d) => a + d.p50, 0);
  const usual = days.reduce((a, d) => a + (d.closed ? 0 : d.usual), 0);
  const best = [...f.backtest].sort((a, b) => a.wape - b.wape);
  const staffByDate = new Map((staffing?.days ?? []).map((d) => [d.date, d]));
  const alerts = buildAlerts(days, staffing);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Forecast & staffing — {ws.settings.businessName}</h1>
          <p className="text-sm text-stone-600">
            {dateLabel(first, days[0]?.dow ?? 0)} → {dateLabel(days[days.length - 1].date, days[days.length - 1].dow)} · trained on {f.historyDays} days of your sales ({f.firstDate} → {f.lastDate})
            {f.gapDays > 0 && ` · planning ${f.gapDays} days beyond your latest data`}
          </p>
        </div>
        <PlanAhead start={first} defaultStart={defaultStart} />
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Tile label="Expected sales (14 days)" value={gbp(total)} sub={`${pct(usual ? total / usual - 1 : null)} vs a normal fortnight`} />
        <Tile label="Typical error" value={`±${Math.round((best[0]?.wape ?? 0) * 100)}%`} sub={`per day, tested on your past ${f.backtest.length ? "8 weeks" : "data"}`} />
        <Tile label="Model used" value={MODEL_LABELS[f.method]} sub="picked because it was most accurate on your data" small />
        {staffing && <Tile label="Staff hours planned" value={`${Math.round(staffing.totals.staffHours)}`} sub={staffing.totals.usualWages !== null ? `${Math.round(staffing.totals.usualStaffHours ?? 0)} on your usual rota · ${staffing.totals.usualWages >= staffing.totals.wages ? `${gbp(staffing.totals.usualWages - staffing.totals.wages)} wages saved` : `${gbp(staffing.totals.wages - staffing.totals.usualWages)} more wages, put where trade is`}` : `${gbp(staffing.totals.wages)} wages`} tone={staffing.totals.usualWages && staffing.totals.usualWages > staffing.totals.wages ? "good" : undefined} />}
      </section>

      {alerts.length > 0 && (
        <section className="card">
          <h2 className="text-lg font-semibold">Heads-up for the next two weeks</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {alerts.map((a, i) => (
              <li key={i} className={`rounded-lg border p-3 ${a.tone === "bad" ? "border-red-200 bg-red-50/60" : a.tone === "warn" ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/50"}`}>
                <span className="font-medium">{a.title}</span> — {a.detail}
              </li>
            ))}
          </ul>
        </section>
      )}

      {check && <CheckCard c={check} />}

      <section className="card">
        <h2 className="text-lg font-semibold">Day by day</h2>
        <p className="mt-1 text-xs text-stone-600">Bar = most likely sales; whisker = likely range (8 days in 10 land inside it). Grey tick = a normal day of that weekday.</p>
        <DayChart days={days} />
        <div className="mt-4 overflow-x-auto">
          <table className="data">
            <thead><tr><th>Day</th><th className="text-right">Expected</th><th className="text-right">Range</th><th className="text-right">vs normal</th><th>Why</th><th>Weather</th><th>Staff plan</th></tr></thead>
            <tbody>
              {days.map((d) => {
                const s = staffByDate.get(d.date);
                return (
                  <tr key={d.date}>
                    <td className="whitespace-nowrap font-medium">{dateLabel(d.date, d.dow)}</td>
                    {d.closed ? <td colSpan={3} className="text-stone-500">{d.ownerEvents.length ? "Closed (your event)" : "Closed (based on your history)"}</td> : (
                      <>
                        <td className="text-right tabular-nums">{gbp(d.p50)}</td>
                        <td className="whitespace-nowrap text-right text-xs tabular-nums text-stone-500">{gbp(d.p10)}–{gbp(d.p90)}</td>
                        <td className={`text-right tabular-nums ${d.p50 > d.usual * 1.15 ? "font-medium text-emerald-800" : d.p50 < d.usual * 0.85 ? "text-red-700" : ""}`}>{pct(d.usual ? d.p50 / d.usual - 1 : null)}</td>
                      </>
                    )}
                    <td className="text-xs">
                      {d.ownerEvents.map((e) => <span key={e} className="pill mr-1 bg-emerald-100 text-emerald-900">{e}</span>)}
                      {d.events.filter((e) => e !== "University holidays").map((e) => <span key={e} className="pill mr-1 bg-stone-100 text-stone-700">{e}</span>)}
                    </td>
                    <td className="whitespace-nowrap text-xs text-stone-600">{d.weather ? `${Math.round(d.weather.tempMax)}°C${d.weather.rainMm >= 1 ? ` · ${d.weather.rainMm.toFixed(0)}mm rain` : ""}` : "—"}</td>
                    <td className="text-xs">{s && !s.closed ? <ShiftSummary s={s} /> : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {staffing && <StaffingDetail plan={staffing} days={days} splh={bench.targetSplh} minStaff={bench.minStaff} />}

      <section className="card">
        <h2 className="text-lg font-semibold">Upcoming events & your own knowledge</h2>
        <p className="mt-1 text-sm text-stone-600">
          The calendar already includes bank holidays, Eid, Ramadan, Diwali, Christmas, university terms and paydays, and the model learns from your own past occurrences how much each one moves your sales. Add anything only you know — a match, roadworks, a private booking, or a corrected Eid date.
        </p>
        <div className="mt-4">
          <OwnerEvents events={ws.settings.ownerEvents ?? []} today={first} aiAvailable={aiEnabled()} />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="text-lg font-semibold">How accurate is it?</h2>
          <p className="mt-1 text-sm text-stone-600">{f.accuracyNote}</p>
          <table className="data mt-3">
            <thead><tr><th>Method</th><th className="text-right">Average error</th></tr></thead>
            <tbody>
              {best.map((b) => (
                <tr key={b.model}><td>{b.label}{b.model === f.method && <span className="pill ml-2 bg-emerald-100 text-emerald-900">used</span>}</td><td className="text-right tabular-nums">{(b.wape * 100).toFixed(1)}%</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">Each method forecast 4 past fortnights it hadn&apos;t seen, and was scored against what you actually took. {f.mlNote}</p>
          {f.eventChecks.length > 0 && (
            <>
              <div className="label mt-4">Past special days: forecast vs what happened</div>
              <table className="data mt-1">
                <thead><tr><th>Day</th><th className="text-right">Actual</th><th className="text-right">Chosen model</th></tr></thead>
                <tbody>
                  {f.eventChecks.slice(-8).map((e) => {
                    const pred = e[f.method] ?? e.pattern ?? e.naive;
                    return (
                      <tr key={e.date}><td>{e.name}<span className="block text-xs text-stone-500">{e.date}</span></td><td className="text-right tabular-nums">{gbp(e.actual)}</td><td className="text-right tabular-nums">{pred === null ? "—" : `${gbp(pred)} (${pct(pred / e.actual - 1)})`}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </section>
        <section className="card">
          <h2 className="text-lg font-semibold">What drives your sales</h2>
          {f.effects.length > 0 && (
            <table className="data mt-3">
              <thead><tr><th>Measured in your data</th><th className="text-right">vs a normal day</th><th className="text-right">Times seen</th></tr></thead>
              <tbody>
                {f.effects.map((e) => (
                  <tr key={e.label}><td>{e.label}</td><td className={`text-right tabular-nums ${e.ratio > 1.05 ? "text-emerald-800" : e.ratio < 0.95 ? "text-red-700" : ""}`}>{pct(e.ratio - 1)}</td><td className="text-right tabular-nums text-stone-500">{e.n}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {f.drivers.length > 0 && (
            <>
              <div className="label mt-4">What the machine-learning model leans on</div>
              <ul className="mt-2 space-y-1 text-sm">
                {f.drivers.slice(0, 8).map((d) => (
                  <li key={d.label} className="flex items-center gap-2">
                    <span className="w-40 shrink-0 text-stone-700">{d.label}</span>
                    <span className="h-2 rounded bg-ink" style={{ width: `${Math.max(2, d.share * 220)}px` }} />
                    <span className="text-xs text-stone-500">{Math.round(d.share * 100)}%</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {f.weatherNote && <p className="mt-3 text-xs text-stone-500">{f.weatherNote}</p>}
          <p className="mt-3 text-xs text-stone-500">Weather: Open-Meteo (real history + 16-day forecast). Religious and term dates are approximate — correct them above if yours differ.</p>
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, tone, small }: { label: string; value: string; sub?: string; tone?: "good" | "bad"; small?: boolean }) {
  return (
    <div className="card p-4">
      <div className="label">{label}</div>
      <div className={`mt-1 font-semibold ${small ? "text-base" : "text-xl"} ${tone === "good" ? "text-emerald-800" : tone === "bad" ? "text-red-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

function DayChart({ days }: { days: ForecastDay[] }) {
  const W = 760, H = 180, pad = 24;
  const max = Math.max(1, ...days.map((d) => Math.max(d.p90, d.usual)));
  const bw = (W - pad) / days.length;
  const y = (v: number) => H - 20 - (v / max) * (H - 40);
  return (
    <div className="mt-3 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[640px]" role="img" aria-label="Daily sales forecast">
        {days.map((d, i) => {
          const x = pad + i * bw;
          const special = d.events.some((e) => !/University|Payday|Ramadan/.test(e)) || d.ownerEvents.length > 0;
          return (
            <g key={d.date}>
              <title>{`${d.date}: ${gbp(d.p50)} (range ${gbp(d.p10)}–${gbp(d.p90)}), normal ${gbp(d.usual)}`}</title>
              {!d.closed && <rect x={x + bw * 0.2} y={y(d.p50)} width={bw * 0.6} height={H - 20 - y(d.p50)} rx={3} fill={special ? "#b45309" : "#047857"} opacity={0.85} />}
              {!d.closed && <line x1={x + bw / 2} x2={x + bw / 2} y1={y(d.p10)} y2={y(d.p90)} stroke="#1c1b19" strokeWidth={1.5} />}
              <line x1={x + bw * 0.15} x2={x + bw * 0.85} y1={y(d.usual)} y2={y(d.usual)} stroke="#a8a29e" strokeWidth={2} strokeDasharray="3 2" />
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="#57534e">{DOW[d.dow][0]}{+d.date.slice(8)}</text>
              {d.closed && <text x={x + bw / 2} y={H - 26} textAnchor="middle" fontSize={9} fill="#a8a29e">closed</text>}
            </g>
          );
        })}
      </svg>
      <div className="flex gap-4 text-xs text-stone-600">
        <span><span className="mr-1 inline-block h-2 w-3 rounded bg-emerald-700" />normal day</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded bg-amber-700" />special day</span>
      </div>
    </div>
  );
}

/** "3 × 17:00–23:00, 1 × 12:00–16:00" */
function groupShifts(s: StaffingDay) {
  const m = new Map<string, number>();
  for (const sh of s.shifts) m.set(`${hh(sh.start)}–${hh(sh.end)}`, (m.get(`${hh(sh.start)}–${hh(sh.end)}`) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

function ShiftSummary({ s }: { s: StaffingDay }) {
  return (
    <span className="whitespace-nowrap">
      {Math.round(s.staffHours)} staff-hrs
      {s.change !== null && Math.abs(s.change) >= 1 && <span className={s.change < 0 ? "ml-1 text-emerald-800" : "ml-1 text-amber-800"}>({s.change > 0 ? "+" : "−"}{Math.abs(Math.round(s.change))} vs usual)</span>}
    </span>
  );
}

function StaffingDetail({ plan, days, splh, minStaff }: { plan: StaffingPlan; days: ForecastDay[]; splh: number; minStaff: number }) {
  const open = plan.days.filter((d) => !d.closed);
  const hours = [...new Set(open.flatMap((d) => d.needed.map((n) => n.hour)))].sort((a, b) => a - b);
  const salesBy = new Map(days.map((d) => [d.date, d]));
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Recommended rota</h2>
      <p className="mt-1 text-sm text-stone-600">
        One person per {gbp(splh)} of expected sales an hour, never fewer than {minStaff} (change these under <Link href="/#benchmarks" className="underline">your benchmarks</Link>). Shifts are at least 3 hours. Wages at {gbp(plan.costPerStaffHour)}/staff-hour {plan.costSource === "rota" ? "from your rota" : "(default — import your rota for your real rate)"}.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr><th />{hours.map((h) => <th key={h} className="px-1 font-normal text-stone-500">{String(h).padStart(2, "0")}</th>)}<th className="pl-3 text-left font-normal text-stone-500">Shifts</th><th className="pl-3 text-right font-normal text-stone-500">Wages %</th></tr>
          </thead>
          <tbody>
            {open.map((d) => {
              const fd = salesBy.get(d.date)!;
              return (
                <tr key={d.date}>
                  <th className="whitespace-nowrap pr-2 text-left font-medium text-stone-600">{dateLabel(d.date, fd.dow)}</th>
                  {hours.map((h) => {
                    const n = d.needed.find((x) => x.hour === h);
                    if (!n) return <td key={h} className="h-8 w-9 rounded bg-stone-50" />;
                    const diff = n.usual === null ? 0 : n.staff - n.usual;
                    const bg = diff <= -1 ? "bg-emerald-100" : diff >= 1 ? "bg-amber-100" : "bg-stone-100";
                    return (
                      <td key={h} className={`h-8 w-9 rounded text-center tabular-nums ${bg}`} title={`${hh(h)}: ${n.staff} needed${n.onCall ? ` (+${n.onCall} on call if busy)` : ""}${n.usual !== null ? ` · usually ${n.usual.toFixed(1)} on` : ""}`}>
                        {n.staff}{n.onCall > 0 && <sup className="text-amber-700">+{n.onCall}</sup>}
                      </td>
                    );
                  })}
                  <td className="min-w-80 pl-3 text-stone-700">{groupShifts(d).map(([k, n]) => `${n} × ${k}`).join(", ")}</td>
                  <td className="pl-3 text-right tabular-nums">{d.wagePct === null ? "—" : `${Math.round(d.wagePct * 100)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-stone-600">
        <span><span className="mr-1 inline-block h-2 w-3 rounded bg-emerald-100" />fewer than your usual rota</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded bg-amber-100" />more than usual</span>
        <span><sup className="text-amber-700">+1</sup> keep one person on call — needed if the day lands at the busy end of the range</span>
      </div>
      {open.some((d) => d.notes.length) && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">Compared with your usual rota, day by day</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-stone-700">
            {open.flatMap((d) => d.notes.map((n) => <li key={d.date + n}><span className="font-medium">{dateLabel(d.date, salesBy.get(d.date)!.dow)}:</span> {n}</li>))}
          </ul>
        </details>
      )}
    </section>
  );
}

function buildAlerts(days: ForecastDay[], staffing: StaffingPlan | null) {
  const out: { title: string; detail: string; tone: "good" | "warn" | "bad" }[] = [];
  const sb = new Map((staffing?.days ?? []).map((d) => [d.date, d]));
  for (const d of days) {
    if (d.closed) continue;
    const r = d.usual ? d.p50 / d.usual : 1;
    const s = sb.get(d.date);
    const label = dateLabel(d.date, d.dow);
    const why = [...d.ownerEvents, ...d.events.filter((e) => !/University|Ramadan \(day/.test(e))].join(", ");
    if (r >= 1.3) {
      out.push({ title: `${label}: about ${Math.round((r - 1) * 100)}% busier than a normal ${DOW[d.dow]}`, detail: `${why ? `${why}. ` : ""}Expect ${gbp(d.p50)} (up to ${gbp(d.p90)}).${s?.change && s.change > 0 ? ` Add ${Math.round(s.change)} staff-hours vs your usual rota and order stock to match.` : " Order stock to match."}`, tone: "warn" });
    } else if (r <= 0.8) {
      out.push({ title: `${label}: about ${Math.round((1 - r) * 100)}% quieter than normal`, detail: `${why ? `${why}. ` : ""}Expect ${gbp(d.p50)}.${s?.change && s.change < 0 ? ` Cut ${Math.abs(Math.round(s.change))} staff-hours and reduce prep.` : " Reduce prep and perishables."}`, tone: "bad" });
    }
    if (d.weather && d.weather.rainMm >= 8 && d.channels.some((c) => /deliveroo|uber|just eat/i.test(c.name))) {
      out.push({ title: `${label}: heavy rain forecast (${d.weather.rainMm.toFixed(0)}mm)`, detail: "Delivery orders usually rise on wet days — make sure packers and drivers are covered.", tone: "warn" });
    }
  }
  if (staffing?.totals.usualWages && staffing.totals.usualWages - staffing.totals.wages > 100) {
    out.push({ title: `Following this rota saves about ${gbp(staffing.totals.usualWages - staffing.totals.wages)} in wages over 14 days`, detail: `${Math.round(staffing.totals.usualStaffHours! - staffing.totals.staffHours)} fewer staff-hours than your usual pattern, moved to the hours that need them.`, tone: "good" });
  }
  return out.slice(0, 8);
}

function CheckCard({ c }: { c: ForecastCheck }) {
  const total = c.days.reduce((a, d) => a + d.actual, 0);
  const predicted = c.days.reduce((a, d) => a + d.p50, 0);
  return (
    <section className="card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">How last week&apos;s forecast did</h2>
        <span className="text-sm">Week of {dateLabel(c.weekStart, 0)} · off by <span className="font-semibold">{Math.round(c.wape * 100)}%</span> a day on average · {c.inside} of {c.days.length} days inside the likely range</span>
      </div>
      <p className="mt-1 text-xs text-stone-500">
        {c.source === "saved"
          ? `The forecast TrueMargin showed on ${c.madeOn}, against what you actually took.`
          : "No forecast was saved before that week, so the model was retrained on your sales from before it only and predicted it blind (using the weather that actually happened)."}
        {" "}Week total: predicted {gbp(predicted)}, actual {gbp(total)} ({pct(predicted / total - 1)}).
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="data text-sm">
          <thead><tr><th>Day</th><th className="text-right">Predicted</th><th className="text-right">Likely range</th><th className="text-right">Actual</th><th className="text-right">Difference</th></tr></thead>
          <tbody>
            {c.days.map((d) => {
              const inside = d.actual >= d.p10 && d.actual <= d.p90;
              return (
                <tr key={d.date}>
                  <td className="whitespace-nowrap">{dateLabel(d.date, (new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7)}</td>
                  <td className="text-right tabular-nums">{gbp(d.p50)}</td>
                  <td className="text-right text-xs tabular-nums text-stone-500">{gbp(d.p10)}–{gbp(d.p90)}</td>
                  <td className="text-right tabular-nums">{gbp(d.actual)}</td>
                  <td className={`text-right tabular-nums ${inside ? "" : "text-amber-800"}`}>{pct(d.actual / d.p50 - 1)}{inside ? "" : " · outside range"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-stone-500">Every upload retrains the model on your full history, so it keeps learning your venue.</p>
    </section>
  );
}
