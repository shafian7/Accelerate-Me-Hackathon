import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { computeInsights } from "@/lib/analytics";
import { ENTITIES, ENTITY_IDS } from "@/lib/canonical";
import { loadHistory, overridesFor, readWorkspace } from "@/lib/store";
import { runForecast } from "@/lib/forecast/run";
import type { SeriesInfo } from "@/lib/history";
import { compareLatestWeek, freshness, progressSince, todayUk, weeklyFigures, type Freshness, type Progress, type Week, type WeekComparison } from "@/lib/status";
import BenchmarksPanel from "@/components/BenchmarksPanel";
import { DeleteDatasetButton, DemoButtons, SettingsForm } from "@/components/WorkspaceActions";
import { uploadAccess } from "@/lib/entitlements";
import { ActionList } from "@/components/ActionList";
import { loadActions } from "@/lib/foundry";

const SAMPLES = [
  ["square-item-sales.csv", "Till: Square item sales (2 sites, 6 weeks)"],
  ["deputy-timesheets.csv", "Rota: Deputy timesheets"],
  ["overheads.csv", "Overheads spreadsheet"],
  ["marketing.csv", "Marketing spend"],
  ["cafe-purchases.csv", "Supplier invoices + waste log (café)"],
  ["curry-house-sales-by-hour.csv", "Curry house: 23 months of hourly sales by channel"],
  ["curry-house-rota.csv", "Curry house rota (8 weeks)"],
  ["curry-house-overheads.csv", "Curry house overheads"],
  ["curry-house-purchases.csv", "Curry house supplier invoices + waste"],
  ["messy-restaurant-till.csv", "Unknown restaurant till export (try the AI mapper)"],
  ["curry-house-deliveroo-statement.csv", "Curry house: Deliveroo order statement"],
  ["curry-house-card-settlements.csv", "Curry house: card settlements (Dojo)"],
  ["curry-house-bookings.csv", "Curry house: OpenTable bookings"],
  ["curry-house-cash-up.csv", "Curry house: daily cash-ups"],
  ["curry-house-bank-statement.csv", "Curry house: bank statement (every bill)"],
  ["curry-house-reviews.csv", "Curry house: Google & TripAdvisor reviews"],
  ["curry-house-stock-take.csv", "Curry house: month-end stock takes"],
  ["cafe-recipe-costings.csv", "Café: dish costings"],
  ["trattoria-recipe-costings.csv", "Restaurant: recipe costings by ingredient"],
];

const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

export default function Home(props: PageProps<"/workspace">) {
  return (
    <div className="space-y-8">
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Workspace searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

function WorkspaceSkeleton() {
  return (
    <>
      <div className="h-9 w-72 animate-pulse rounded bg-stone-200" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card h-32 animate-pulse" />)}</div>
    </>
  );
}

function Hero() {
  return (
    <section>
      <h1 className="text-3xl font-semibold tracking-tight">Where is your venue making — and losing — money?</h1>
      <p className="mt-2 max-w-2xl text-stone-600">
        Drop in the exports you already have — till, rota, overheads, marketing. TrueMargin maps any CSV layout onto one model and shows profit by hour, overstaffed shifts, delivery-app commission, menu margins and which campaigns pay.
      </p>
    </section>
  );
}

async function Workspace({ searchParams }: { searchParams: PageProps<"/workspace">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const ws = await readWorkspace();
  const access = await uploadAccess();
  const inDemo = access.reason === "demo";
  const { data, series } = await loadHistory(ws.datasets);
  const insights = computeInsights(data, ws.settings.businessType, overridesFor(ws));
  const counts = Object.fromEntries(ENTITY_IDS.map((e) => [e, data[e].length]));
  const today = todayUk();
  const fresh = freshness(series, today);
  const weeks = insights.hasData ? weeklyFigures(data, insights) : [];
  const cmp = compareLatestWeek(weeks);
  const progress = insights.hasData ? progressSince(data, insights, ws.settings.businessType, overridesFor(ws)) : null;

  return (
    <>
      {insights.hasData ? (
        <>
          <section className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{ws.settings.businessName || "Your venue"}</h1>
              <p className="text-sm text-stone-500">{cmp ? `Last full week: ${fmtDay(cmp.latest.start)} – ${fmtDay(cmp.latest.end)}` : "Waiting for a full Monday–Sunday week of sales"} · today {fmtDay(today)}</p>
            </div>
            <BigUploadButton locked={access.reason} />
          </section>
          <KpiStrip cmp={cmp} />
          <Suspense fallback={<div className="card h-40 animate-pulse" />}>
            <TopActions readOnly={inDemo} />
          </Suspense>
        </>
      ) : (
        <Hero />
      )}

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <SettingsForm businessType={ws.settings.businessType} businessName={ws.settings.businessName} />
          <DemoButtons hasData={ws.datasets.length > 0} inDemo={inDemo} />
        </div>
        <p className="text-xs text-stone-500">
          Judging against: wages ≈ {Math.round(insights.profile.targetLabourPct * 100)}% of sales, stock ≈ {Math.round(insights.profile.cogsPct * 100)}%, £{insights.profile.targetSplh} sales per staff hour. <a href="#benchmarks" className="underline">Where these come from / change them ↓</a>
        </p>
      </section>

      <ImportedBanner sp={sp} />
      {fresh.length > 0 && <StatusPanel fresh={fresh} today={today} locked={access.reason} />}

      <section className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {ENTITY_IDS.map((e) => {
          const t = tileFor(e, counts[e], insights);
          return (
            <div key={e} className="card">
              <div className="label">{ENTITIES[e].plural}</div>
              <div className={`mt-1 text-2xl font-semibold ${t.tone === "bad" ? "text-red-700" : t.tone === "good" ? "text-emerald-800" : ""}`}>{t.value}</div>
              <div className="text-xs text-stone-500">{t.sub}</div>
              {counts[e] > 0 && <div className="mt-1 text-[11px] text-stone-400">{counts[e].toLocaleString("en-GB")} rows imported</div>}
            </div>
          );
        })}
      </section>
      {insights.hasData && (
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/insights" className="btn">See the full analysis →</Link>
          <Link href="/forecast" className="btn-ghost">Forecast & rota</Link>
          {insights.totalLeakMonthly > 0 && <span className="text-sm text-stone-600">Up to <span className="font-semibold text-red-700">{gbp(insights.totalLeakMonthly)}/month</span> leaking — the analysis shows where.</span>}
        </div>
      )}

      {weeks.filter((w) => w.full).length >= 2 && <Trend weeks={weeks.filter((w) => w.full).slice(-12)} />}
      {progress && <ProgressPanel p={progress} />}

      <section className="grid gap-6 md:grid-cols-2">
        <div className="card">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Your data</h2>
            <UploadButton locked={access.reason} />
          </div>
          {series.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">Nothing yet. Import a file or load a demo.</p>
          ) : (
            <ul className="mt-3 divide-y divide-stone-100">
              {series.map((sr) => <SeriesRow key={sr.key} sr={sr} readOnly={inDemo} />)}
            </ul>
          )}
          <p className="mt-3 text-xs text-stone-500">Each weekly upload joins the history above. Where uploads cover the same day and site, the newest one counts, so nothing is double-counted.{ws.templates.length > 0 && ` Remembered layouts (import without review): ${ws.templates.map((t) => t.name).join(", ")}.`}</p>
        </div>

        <div className="card">
          <h2 className="font-semibold">What you can see now</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {insights.detectors.map((d) => (
              <li key={d.id} className="flex items-start gap-2">
                <span className={`pill ${d.unlocked ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>{d.unlocked ? "On" : "Locked"}</span>
                <span>
                  {d.name}
                  {!d.unlocked && <span className="block text-xs text-stone-500">Needs: {d.needs.map((n) => ENTITIES[n].plural.toLowerCase()).join(" + ")}</span>}
                </span>
              </li>
            ))}
          </ul>
          {insights.hasData && <Link href="/insights" className="btn mt-4">Open insights →</Link>}
        </div>
      </section>

      <BenchmarksPanel key={ws.settings.businessType} businessType={ws.settings.businessType} overrides={overridesFor(ws) ?? {}} />

      <section className="card">
        <h2 className="font-semibold">Sample exports</h2>
        <p className="mt-1 text-sm text-stone-600">Realistic, slightly messy files for a two-site Manchester café (6 weeks) and a Rusholme curry house (23 months — enough to train the demand model), plus a restaurant till export in an unknown layout. Download one and import it to see the mapping step.</p>
        <ul className="mt-3 grid gap-2 text-sm md:grid-cols-2">
          {SAMPLES.map(([f, label]) => (
            <li key={f}><a className="link" href={`/samples/${f}`} download>{f}</a> <span className="text-stone-500">— {label}</span></li>
          ))}
        </ul>
      </section>
    </>
  );
}

type Ins = ReturnType<typeof computeInsights>;

/** One headline figure per kind of data, so the workspace reads as a summary, not a file list. */
function tileFor(e: (typeof ENTITY_IDS)[number], n: number, ins: Ins): { value: string; sub: string; tone?: "good" | "bad" } {
  if (!n) return { value: "—", sub: "not imported yet" };
  const k = ins.kpis;
  switch (e) {
    case "sale":
      // Profit only means something once wages are in; before that it's just sales minus estimated stock.
      if (!ins.kpis.labour) return { value: `${gbp(k.avgWeeklySales)}/wk`, sub: "sales · add your rota to see profit" };
      return { value: `${gbp(k.avgWeeklySales)}/wk`, sub: `sales · profit ${gbp(ins.monthly.profit)}/month`, tone: ins.monthly.profit < 0 ? "bad" : undefined };
    case "shift":
      return { value: pct(k.labourPct), sub: `of sales on wages · target ${pct(ins.profile.targetLabourPct)}`, tone: k.labourPct !== null && k.labourPct > ins.profile.targetLabourPct + 0.03 ? "bad" : "good" };
    case "cost":
      return { value: `${gbp(ins.monthly.overheads)}/mo`, sub: `overheads · ${pct(ins.overheads.pctSales)} of sales` };
    case "purchase":
      return { value: pct(ins.stock.pctSales), sub: `of sales on stock · ${gbp(ins.stock.waste.monthly)}/mo wasted`, tone: ins.stock.pctSales !== null && ins.stock.pctSales > ins.profile.cogsPct + 0.03 ? "bad" : undefined };
    case "marketing": {
      const measured = ins.marketing.campaigns.filter((c) => c.netReturn !== null);
      const ret = measured.reduce((a, c) => a + (c.netReturn ?? 0), 0);
      return { value: `${gbp(ins.monthly.marketing)}/mo`, sub: measured.length ? `spend · campaigns returned ${gbp(ret)}` : "spend · no campaigns measurable yet", tone: measured.length ? (ret < 0 ? "bad" : "good") : undefined };
    }
    default:
      return { value: n.toLocaleString("en-GB"), sub: `${ENTITIES[e].plural.toLowerCase()} rows · see Profit & loss` };
  }
}

function ImportedBanner({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const entity = typeof sp.imported === "string" && sp.imported in ENTITIES ? (sp.imported as keyof typeof ENTITIES) : null;
  if (!entity) return null;
  const n = Number(sp.n) || 0;
  const skipped = Number(sp.skipped) || 0;
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      ✓ Imported {n.toLocaleString("en-GB")} {ENTITIES[entity].plural.toLowerCase()} — the figures below now include them.
      {skipped > 0 && <span className="text-amber-800"> {skipped} rows couldn&apos;t be read and were skipped.</span>}
      {sp.saved === "1" && " Column matching remembered: next time a file with the same columns goes straight to your insights."}
      {Number(sp.updated) > 0 && <span className="block">{sp.updated} day(s) were already in your history and now use this upload&apos;s figures — nothing is counted twice.</span>}
      {" "}<Link href="/upload" className="underline">Import another file</Link>
    </div>
  );
}

const fmtDay = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

function SeriesRow({ sr, readOnly }: { sr: SeriesInfo; readOnly: boolean }) {
  const dated = sr.from && sr.to;
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-medium">{ENTITIES[sr.entity].plural}</span>
          <span className="text-stone-500"> · {sr.label}{sr.site ? ` · ${sr.site}` : ""}</span>
        </div>
        <span className="text-xs text-stone-500">{sr.rows.toLocaleString("en-GB")} rows</span>
      </div>
      <div className="text-xs text-stone-600">
        {dated ? `${fmtDay(sr.from)} → ${fmtDay(sr.to)}` : sr.entity === "cost" ? "Current list of bills" : "Campaign list"} · {sr.uploads.length} upload{sr.uploads.length > 1 ? "s" : ""}
      </div>
      {sr.gaps.length > 0 && (
        <div className="mt-1 text-xs text-amber-800">Missing: {sr.gaps.map((g) => `${fmtDay(g.from)} – ${fmtDay(g.to)}`).join(", ")}. Upload those weeks if you have them.</div>
      )}
      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-stone-500">Uploads</summary>
        <table className="data mt-1 text-xs">
          <tbody>
            {sr.uploads.map((u) => (
              <tr key={u.datasetId}>
                <td className="max-w-40 truncate" title={u.filename}>{u.filename}</td>
                <td className="whitespace-nowrap">{u.from ? `${fmtDay(u.from)} → ${fmtDay(u.to)}` : new Date(u.importedAt).toLocaleDateString("en-GB")}</td>
                <td className="whitespace-nowrap">
                  {u.kept.toLocaleString("en-GB")} rows{u.kept < u.rows && <span className="text-stone-500" title="Newer uploads replaced some of these days"> (of {u.rows.toLocaleString("en-GB")})</span>}
                  {u.errorCount > 0 && <span className="ml-1 text-amber-700">({u.errorCount} skipped)</span>}
                </td>
                <td>{!readOnly && <DeleteDatasetButton id={u.datasetId} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </li>
  );
}

const pts = (n: number) => `${Math.abs(Math.round(n * 1000) / 10)} pts`;

function StatusPanel({ fresh, today, locked }: { fresh: Freshness[]; today: string; locked: LockReason }) {
  const due = fresh.filter((f) => f.due);
  return (
    <section className={`card ${due.length ? "border-amber-200" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{due.length ? "Time for this week's upload" : "Up to date"}</h2>
        <span className="text-xs text-stone-500">Today: {fmtDay(today)}</span>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {fresh.map((f) => (
          <li key={f.entity} className={f.due ? "text-amber-900" : "text-stone-700"}>
            {f.due ? "⚠" : "✓"} <span className="font-medium">{f.label}</span> up to {fmtDay(f.through)} ({f.daysAgo === 0 ? "today" : `${f.daysAgo} day${f.daysAgo > 1 ? "s" : ""} ago`})
            {f.due && f.missingFrom && <> — missing {fmtDay(f.missingFrom)} → {fmtDay(f.missingTo)}</>}
          </li>
        ))}
      </ul>
      {due.length > 0 && <div className="mt-3"><UploadButton locked={locked} label="Upload the missing week" /></div>}
    </section>
  );
}

/** The four headline figures: last full week vs the week before and the 4-week average, plus next week's forecast. */
function KpiStrip({ cmp }: { cmp: WeekComparison | null }) {
  const L = cmp?.latest;
  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Headline figures">
      <Kpi label="Sales · last week" now={L?.sales ?? null} prev={cmp?.previous?.sales ?? null} avg={cmp?.average?.sales ?? null} fmt={gbp} missing="needs a full week of sales" />
      <Kpi label="Wages % · last week" now={L?.wagesPct ?? null} prev={cmp?.previous?.wagesPct ?? null} avg={cmp?.average?.wagesPct ?? null} fmt={(x) => pct(x)} diff={pts} lowerIsBetter missing="add that week's rota" />
      <Kpi label="Est. profit · last week" now={L?.profit ?? null} prev={cmp?.previous?.profit ?? null} avg={cmp?.average?.profit ?? null} fmt={gbp} missing="add that week's rota" />
      <Suspense fallback={<div className="card"><div className="label">Next 7 days · forecast</div><div className="mt-2 h-8 w-28 animate-pulse rounded bg-stone-100" /><div className="mt-2 h-3 w-36 animate-pulse rounded bg-stone-100" /></div>}>
        <NextWeekKpi lastWeek={L?.sales ?? null} />
      </Suspense>
    </section>
  );
}

function Delta({ now, base, name, diff, lowerIsBetter }: { now: number; base: number | null; name: string; diff?: (x: number) => string; lowerIsBetter?: boolean }) {
  if (base === null) return null;
  const d = now - base;
  if (!diff && Math.abs(base) < 1) return null;
  const txt = diff ? diff(d) : `${Math.abs(Math.round((d / Math.abs(base)) * 100))}%`;
  const flat = diff ? Math.abs(d) < 0.0005 : Math.abs(d / base) < 0.005;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap text-xs">
      <span className={`pill tabular-nums ${flat ? "bg-stone-100 text-stone-600" : good ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{flat ? "—" : d > 0 ? "▲" : "▼"} {flat ? "flat" : txt}</span>
      <span className="text-stone-500">vs {name}</span>
    </div>
  );
}

function Kpi({ label, now, prev, avg, fmt, diff, lowerIsBetter, missing }: { label: string; now: number | null; prev: number | null; avg: number | null; fmt: (x: number) => string; diff?: (x: number) => string; lowerIsBetter?: boolean; missing: string }) {
  return (
    <div className="card">
      <div className="label truncate" title={label}>{label}</div>
      {now === null ? (
        <>
          <div className="mt-1 text-3xl font-semibold text-stone-300">—</div>
          <div className="mt-2 text-xs text-stone-500">{missing}</div>
        </>
      ) : (
        <>
          <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{fmt(now)}</div>
          <div className="mt-2 space-y-1">
            <Delta now={now} base={prev} name="prev. week" diff={diff} lowerIsBetter={lowerIsBetter} />
            <Delta now={now} base={avg} name="4-week avg" diff={diff} lowerIsBetter={lowerIsBetter} />
          </div>
        </>
      )}
    </div>
  );
}

/** Runs the demand model (streamed in so the rest of the page doesn't wait for it). */
async function NextWeekKpi({ lastWeek }: { lastWeek: number | null }) {
  const { forecast: f } = await runForecast(undefined, { check: false });
  const week = f.ok ? f.days.slice(0, 7) : [];
  const p50 = week.reduce((a, d) => a + (d.closed ? 0 : d.p50), 0);
  const p10 = week.reduce((a, d) => a + (d.closed ? 0 : d.p10), 0);
  const p90 = week.reduce((a, d) => a + (d.closed ? 0 : d.p90), 0);
  return (
    <Link href="/forecast" className="card block transition-colors hover:border-emerald-300">
      <div className="label">Next 7 days · forecast</div>
      {week.length ? (
        <>
          <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{gbp(p50)}</div>
          <div className="mt-2 space-y-1">
            <Delta now={p50} base={lastWeek} name="last week" />
            <div className="text-xs text-stone-500">Likely range {gbp(p10)} – {gbp(p90)}</div>
            <div className="text-xs text-stone-400">{fmtDay(week[0].date).replace(/ \d{4}$/, "")} – {fmtDay(week.at(-1)!.date).replace(/ \d{4}$/, "")}</div>
          </div>
        </>
      ) : (
        <>
          <div className="mt-1 text-3xl font-semibold text-stone-300">—</div>
          <div className="mt-2 text-xs text-stone-500">{f.reason ?? "Not enough sales history yet"}</div>
        </>
      )}
    </Link>
  );
}

function Bars({ title, weeks, value, fmt, target, targetLabel }: { title: string; weeks: Week[]; value: (w: Week) => number | null; fmt: (n: number) => string; target?: number; targetLabel?: string }) {
  const W = 520, H = 150, padL = 8, padB = 22, padT = 10;
  const vals = weeks.map(value);
  const max = Math.max(target ?? 0, ...vals.map((v) => v ?? 0)) * 1.08 || 1;
  const bw = (W - padL * 2) / weeks.length;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const latest = vals.at(-1);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">{title}</h3>
        {latest !== null && latest !== undefined && <span className="text-xs text-stone-500">latest {fmt(latest)}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={title}>
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke="#d6d3d1" strokeWidth={1} />
        {target !== undefined && (
          <g>
            <line x1={padL} x2={W - padL} y1={y(target)} y2={y(target)} stroke="#a8a29e" strokeWidth={1} strokeDasharray="4 3" />
            <text x={W - padL} y={y(target) - 3} textAnchor="end" fontSize={10} fill="#78716c">{targetLabel}</text>
          </g>
        )}
        {weeks.map((w, i) => {
          const v = vals[i];
          const x = padL + i * bw;
          const h = v === null ? 0 : H - padB - y(v);
          return (
            <g key={w.start}>
              <title>{`Week of ${fmtDay(w.start)}: ${v === null ? "no data" : fmt(v)}`}</title>
              <rect x={x} y={padT} width={bw} height={H - padT - padB} fill="transparent" />
              {v !== null && <path d={roundTop(x + 1, y(v), Math.max(1, bw - 2), h)} fill={i === weeks.length - 1 ? "#065f46" : "#059669"} opacity={i === weeks.length - 1 ? 1 : 0.75} />}
              {(i === 0 || i === weeks.length - 1 || weeks.length <= 8) && (
                <text x={x + bw / 2} y={H - 7} textAnchor="middle" fontSize={10} fill="#78716c">{new Date(`${w.start}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Bar with 4px rounded top corners, anchored flat on the baseline. */
function roundTop(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

function Trend({ weeks }: { weeks: Week[] }) {
  const hasWages = weeks.some((w) => w.wagesPct !== null);
  return (
    <section className="card">
      <h2 className="font-semibold">Week by week</h2>
      <p className="mt-1 text-xs text-stone-500">Last {weeks.length} full weeks (Mon–Sun). Hover a bar for the figure. Each new upload adds a week.</p>
      <div className={`mt-3 grid gap-6 ${hasWages ? "lg:grid-cols-2" : ""}`}>
        <Bars title="Net sales per week" weeks={weeks} value={(w) => w.sales} fmt={gbp} />
        {hasWages && <Bars title="Wages as % of sales" weeks={weeks} value={(w) => w.wagesPct} fmt={(x) => pct(x)} target={undefined} />}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-stone-500">Show as a table</summary>
        <table className="data mt-2 text-xs">
          <thead><tr><th>Week of</th><th className="text-right">Sales</th><th className="text-right">Wages %</th><th className="text-right">Profit (est.)</th></tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.start}><td>{fmtDay(w.start)}</td><td className="text-right tabular-nums">{gbp(w.sales)}</td><td className="text-right tabular-nums">{pct(w.wagesPct)}</td><td className="text-right tabular-nums">{w.profit === null ? "—" : gbp(w.profit)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function ProgressPanel({ p }: { p: Progress }) {
  const saved = p.then.atStake - p.now.atStake;
  const nothing = !p.fixed.length && !p.better.length && !p.worse.length && !p.added.length;
  return (
    <section className="card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Progress since {fmtDay(p.since)}</h2>
        <span className="text-sm">
          Money at stake: {gbp(p.then.atStake)} → <span className="font-semibold">{gbp(p.now.atStake)}</span>/month
          {Math.abs(saved) >= 1 && <span className={saved > 0 ? "ml-1 text-emerald-800" : "ml-1 text-red-700"}>({saved > 0 ? `${gbp(saved)} less` : `${gbp(-saved)} more`})</span>}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-6 text-sm text-stone-700">
        {p.then.wagesPct !== null && p.now.wagesPct !== null && <span>Wages {pct(p.then.wagesPct)} → {pct(p.now.wagesPct)} of sales</span>}
        {p.then.stockPct !== null && p.now.stockPct !== null && <span>Stock {pct(p.then.stockPct)} → {pct(p.now.stockPct)} of sales</span>}
      </div>
      {nothing ? (
        <p className="mt-2 text-sm text-stone-600">Same issues as then. Pick one from the analysis and check back after next week&apos;s upload.</p>
      ) : (
        <ul className="mt-3 space-y-1 text-sm">
          {p.fixed.map((x) => <li key={"f" + x.title}><span className="pill mr-2 bg-emerald-100 text-emerald-900">Fixed</span>{x.title} <span className="text-stone-500">(was {gbp(x.monthly)}/mo)</span></li>)}
          {p.better.map((x) => <li key={"b" + x.title}><span className="pill mr-2 bg-emerald-50 text-emerald-800">Better</span>{x.title} <span className="text-stone-500">{gbp(x.from)} → {gbp(x.to)}/mo</span></li>)}
          {p.worse.map((x) => <li key={"w" + x.title}><span className="pill mr-2 bg-red-100 text-red-800">Worse</span>{x.title} <span className="text-stone-500">{gbp(x.from)} → {gbp(x.to)}/mo</span></li>)}
          {p.added.map((x) => <li key={"n" + x.title}><span className="pill mr-2 bg-amber-100 text-amber-900">New</span>{x.title} <span className="text-stone-500">{gbp(x.monthly)}/mo</span></li>)}
        </ul>
      )}
      <p className="mt-2 text-xs text-stone-500">Same checks run on your data as it stood on {fmtDay(p.since)}, compared with today&apos;s.</p>
    </section>
  );
}

type LockReason = "demo" | "unpaid" | null;

/** "Upload this week's files" — or, before a plan is paid, the same button locked and pointing to the plans. */
const LOCK_ICON = <><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 6 0v3" /></>;
const UPLOAD_ICON = <><path d="M10 13V3" /><path d="m6 7 4-4 4 4" /><path d="M4 13v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-2" /></>;

/** Card-sized upload button for the workspace header: one KPI column wide, as tall as a KPI box. */
function BigUploadButton({ locked }: { locked: LockReason }) {
  const size = "min-h-40 w-full sm:w-[calc((100%-1rem)/2)] xl:w-[calc((100%-3rem)/4)]";
  if (!locked) {
    return (
      <Link href="/upload" className={`${size} group flex items-center gap-4 rounded-2xl border border-ink bg-brand p-5 text-ink shadow-sm transition hover:-translate-y-0.5 hover:shadow-md`}>
        <svg viewBox="0 0 20 20" className="h-10 w-10 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>{UPLOAD_ICON}</svg>
        <span>
          <span className="block text-lg font-semibold leading-tight">Upload this week&apos;s files</span>
          <span className="mt-1 block text-xs">Till, rota, invoices — CSV or Excel</span>
        </span>
      </Link>
    );
  }
  return (
    <a href={locked === "demo" ? "/try/exit?to=/pricing" : "/pricing"} className={`${size} group flex items-center gap-4 rounded-2xl border-2 border-dashed border-stone-300 bg-white p-5 text-stone-600 transition hover:border-ink hover:text-ink`} title="Uploading your own files unlocks with a plan">
      <svg viewBox="0 0 20 20" className="h-10 w-10 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>{LOCK_ICON}</svg>
      <span className="min-w-0">
        <span className="block text-lg font-semibold leading-tight">Upload this week&apos;s files</span>
        <span className="mt-1.5 flex items-center gap-2 text-xs text-stone-500">
          Unlocks with a plan
          <span className="rounded bg-brand px-2 py-0.5 text-[11px] font-bold text-ink">Unlock</span>
        </span>
      </span>
    </a>
  );
}

function UploadButton({ locked, label = "Upload this week's files" }: { locked: LockReason; label?: string }) {
  if (!locked) return <Link href="/upload" className="btn">{label}</Link>;
  return (
    <a href={locked === "demo" ? "/try/exit?to=/pricing" : "/pricing"} className="group inline-flex items-center gap-2 rounded-lg border border-dashed border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-500 hover:border-ink hover:text-ink" title="Uploading your own files unlocks with a plan">
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 6 0v3" /></svg>
      {label}
      <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold text-ink">Unlock</span>
    </a>
  );
}

/** The three most valuable things to do this week, first thing on the workspace. */
async function TopActions({ readOnly }: { readOnly: boolean }) {
  const { actions, state } = await loadActions();
  if (!actions.length) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Do this week</h2>
        <Link href="/actions" className="link text-sm">Full action plan →</Link>
      </div>
      <ActionList actions={actions} initial={state} readOnly={readOnly} limit={3} />
    </section>
  );
}
