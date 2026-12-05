import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { DEMOS, isDemo, loadDemo, type DemoId, type DemoResult } from "@/lib/demo";
import { day, gbp, pct, weekday } from "@/lib/format";

export const metadata = { title: "Demo — ProfitLens" };

const STEPS = ["Your exports", "Headline figures", "Money leaks", "Forecast & rota", "Your turn"];

export default function DemoRun(props: PageProps<"/demo/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Run params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

function Loading() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16">
      <div className="h-8 w-72 animate-pulse rounded bg-stone-200" />
      <div className="mt-8 h-96 animate-pulse rounded-2xl bg-stone-100" />
    </div>
  );
}

async function Run({ params, searchParams }: { params: PageProps<"/demo/[id]">["params"]; searchParams: PageProps<"/demo/[id]">["searchParams"] }) {
  await connection();
  const { id } = await params;
  if (!isDemo(id)) notFound();
  const sp = await searchParams;
  const step = Math.min(STEPS.length, Math.max(1, Number(sp.step) || 1));
  const d = await loadDemo(id);
  const demo = DEMOS[id];

  return (
    <div className="bg-[#fafaf7]">
      <div className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <div>
            <Link href="/demo" className="text-sm text-stone-500 hover:text-ink">← All demos</Link>
            <h1 className="text-2xl font-semibold tracking-tight">{demo.name} <span className="text-base font-normal text-stone-500">· {demo.kind}</span></h1>
          </div>
          <span className="rounded-full bg-brand px-3 py-1 text-xs font-bold tracking-wide text-ink uppercase">Simulation</span>
        </div>
        <ol className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-5 pb-4" aria-label="Demo steps">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const state = n < step ? "done" : n === step ? "now" : "next";
            return (
              <li key={s} className="min-w-[120px] flex-1">
                <Link href={`/demo/${id}?step=${n}`} aria-current={state === "now" ? "step" : undefined} className="block">
                  <span className={`block h-1.5 rounded-full ${state === "next" ? "bg-stone-200" : state === "now" ? "bg-brand" : "bg-ink"}`} />
                  <span className={`mt-2 block text-xs font-medium ${state === "next" ? "text-stone-400" : "text-ink"}`}>{n}. {s}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="mx-auto max-w-6xl px-5 py-10">
        {step === 1 && <Exports d={d} />}
        {step === 2 && <Headline d={d} />}
        {step === 3 && <Leaks d={d} />}
        {step === 4 && <Forecast d={d} />}
        {step === 5 && <Finish d={d} id={id} />}

        {step < STEPS.length && (
          <div className="mt-10 flex items-center justify-between border-t border-stone-200 pt-6">
            {step > 1 ? <Link href={`/demo/${id}?step=${step - 1}`} className="btn-ghost">← Back</Link> : <span />}
            <Link href={`/demo/${id}?step=${step + 1}`} className={step === STEPS.length - 1 ? "btn-accent px-6 py-3" : "btn px-6 py-3"}>
              {step === STEPS.length - 1 ? "See what this means for you →" : `Next: ${STEPS[step]} →`}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function Stage({ title, intro, children, aside }: { title: string; intro: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[320px_1fr]">
      <div className="space-y-4">
        <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
        <div className="space-y-3 text-stone-600">{intro}</div>
        {aside}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Exports({ d }: { d: DemoResult }) {
  const rows = d.files.reduce((a, f) => a + f.rows, 0);
  const errors = d.files.reduce((a, f) => a + f.errors, 0);
  return (
    <Stage
      title="Your exports go in"
      intro={
        <>
          <p>An owner drops in the files their systems already produce. No integration, no reformatting.</p>
          <p>ProfitLens works out what each file is and which column means what — here <span className="font-semibold text-ink">{rows.toLocaleString("en-GB")} rows</span> were read with <span className="font-semibold text-ink">{errors === 0 ? "no errors" : `${errors} row${errors > 1 ? "s" : ""} skipped`}</span>.</p>
        </>
      }
    >
      <div className="space-y-3">
        {d.files.map((f) => (
          <div key={f.filename} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-lg bg-ink font-mono text-[10px] font-bold text-brand">CSV</span>
                <div>
                  <div className="font-semibold">{f.filename}</div>
                  <div className="text-xs text-stone-500">{f.rows.toLocaleString("en-GB")} rows · {f.method}</div>
                </div>
              </div>
              <span className="pill bg-brand-soft text-ink">Read as: {f.label}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {f.matched.slice(0, 8).map((m) => (
                <span key={m.field} className="rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-xs">
                  <span className="text-stone-500">{m.column}</span> <span className="text-stone-400">→</span> <span className="font-medium">{m.field}</span>
                </span>
              ))}
              {f.matched.length > 8 && <span className="px-2 py-1 text-xs text-stone-500">+{f.matched.length - 8} more</span>}
            </div>
          </div>
        ))}
      </div>
    </Stage>
  );
}

function Delta({ now, base, lowerIsBetter, pts }: { now: number | null; base: number | null | undefined; lowerIsBetter?: boolean; pts?: boolean }) {
  if (now === null || base === null || base === undefined || (!pts && Math.abs(base) < 1)) return null;
  const d = now - base;
  const txt = pts ? `${Math.abs(d * 100).toFixed(1)} pts` : `${Math.abs(Math.round((d / Math.abs(base)) * 100))}%`;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return <span className={`pill ${good ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{d > 0 ? "▲" : "▼"} {txt}</span>;
}

function Headline({ d }: { d: DemoResult }) {
  const c = d.cmp;
  const k = d.insights.kpis;
  const cards: { label: string; value: string; delta: ReactNode; note: string }[] = c
    ? [
        { label: "Sales · last week", value: gbp(c.latest.sales), delta: <Delta now={c.latest.sales} base={c.previous?.sales} />, note: "vs the week before" },
        { label: "Wages % · last week", value: pct(c.latest.wagesPct), delta: <Delta now={c.latest.wagesPct} base={c.previous?.wagesPct} lowerIsBetter pts />, note: `target ${pct(d.insights.profile.targetLabourPct)}` },
        { label: "Est. profit · last week", value: c.latest.profit === null ? "—" : gbp(c.latest.profit), delta: <Delta now={c.latest.profit} base={c.previous?.profit} />, note: c.latest.profit === null ? "needs the rota" : "after stock, wages, bills" },
        { label: "Margin · whole period", value: pct(k.marginPct, 1), delta: null, note: `${gbp(k.profit)} profit on ${gbp(k.netSales)} sales` },
      ]
    : [
        { label: "Net sales", value: gbp(k.netSales), delta: null, note: `${d.insights.period.days} days of data` },
        { label: "Average week", value: gbp(k.avgWeeklySales), delta: null, note: "net of VAT and refunds" },
        { label: "Transactions", value: k.transactions.toLocaleString("en-GB"), delta: null, note: "orders in the export" },
        { label: "Discounts", value: gbp(k.discounts), delta: null, note: "given away at the till" },
      ];
  return (
    <Stage
      title="Headline figures"
      intro={
        <>
          <p>The first screen an owner sees every Monday: last week against the week before, in plain numbers.</p>
          {c ? <p>Week of {day(c.latest.start)} – {day(c.latest.end, true)}.</p> : <p>This venue uploaded less than a full week of rota data, so profit isn&apos;t shown yet — ProfitLens says what to add instead of guessing.</p>}
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map((x) => (
          <div key={x.label} className="card">
            <div className="label">{x.label}</div>
            <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{x.value}</div>
            <div className="mt-3 flex items-center gap-2 text-xs text-stone-500">{x.delta}{x.note}</div>
          </div>
        ))}
      </div>
    </Stage>
  );
}

function Leaks({ d }: { d: DemoResult }) {
  const leaks = [...d.insights.leaks].sort((a, b) => b.monthly - a.monthly);
  const top = leaks.filter((l) => !l.summary).slice(0, 5);
  return (
    <Stage
      title="Where money leaks"
      intro={
        <>
          <p>Every leak is priced in pounds per month and comes with the change that fixes it — ranked so the owner knows what to do first.</p>
          <div className="rounded-2xl bg-ink p-5 text-white">
            <div className="text-xs font-semibold tracking-wide text-stone-400 uppercase">At stake</div>
            <div className="mt-1 text-4xl font-semibold text-brand tabular-nums">{gbp(d.insights.totalLeakMonthly)}</div>
            <div className="text-sm text-stone-400">a month, across {leaks.filter((l) => !l.summary).length} leaks</div>
          </div>
        </>
      }
    >
      <ol className="space-y-3">
        {top.map((l, i) => (
          <li key={l.id} className="card">
            <div className="flex items-start justify-between gap-4">
              <div className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-ink">{i + 1}</span>
                <div>
                  <div className="font-semibold">{l.title}</div>
                  <p className="mt-1 text-sm text-stone-600">{l.detail}</p>
                  <p className="mt-2 text-sm"><span className="font-semibold">Do this:</span> {l.action}</p>
                </div>
              </div>
              <span className="shrink-0 text-lg font-semibold whitespace-nowrap text-red-700 tabular-nums">{gbp(l.monthly)}<span className="text-xs font-normal text-stone-500">/mo</span></span>
            </div>
          </li>
        ))}
      </ol>
    </Stage>
  );
}

function Forecast({ d }: { d: DemoResult }) {
  const f = d.forecast;
  if (!f.ok) {
    return (
      <Stage title="Forecast & rota" intro={<p>Forecasting needs a little history. This venue uploaded one file covering a few days, so ProfitLens explains what it needs rather than inventing numbers.</p>}>
        <div className="card space-y-3">
          <div className="label">What ProfitLens says</div>
          <p className="text-lg font-medium">{f.reason}</p>
          <p className="text-sm text-stone-600">Try the <Link className="link" href="/demo/curry?step=4">curry house demo</Link> to see a forecast built from 23 months of sales.</p>
        </div>
      </Stage>
    );
  }
  const days = f.days.slice(0, 14);
  const max = Math.max(...days.map((x) => x.p90)) || 1;
  const s = d.staffing?.totals;
  const W = 640, H = 200, padB = 34, padT = 8, bw = W / days.length;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  return (
    <Stage
      title="Forecast & rota"
      intro={
        <>
          <p>A demand forecast trained on this venue&apos;s own sales, with weather and local events, picked by testing models on its past weeks.</p>
          {s && s.usualStaffHours !== null && (
            <div className="rounded-2xl bg-ink p-5 text-white">
              <div className="text-xs font-semibold tracking-wide text-stone-400 uppercase">Rota from the forecast</div>
              <div className="mt-1 text-3xl font-semibold tabular-nums">{Math.round(s.staffHours)} <span className="text-base font-normal text-stone-400">staff hours</span></div>
              <div className="text-sm text-stone-400">vs {Math.round(s.usualStaffHours)} on the usual rota{s.usualWages !== null && s.usualWages > s.wages ? <> · <span className="font-semibold text-brand">{gbp(s.usualWages - s.wages)} less in wages</span></> : null}</div>
            </div>
          )}
        </>
      }
    >
      <div className="card">
        <div className="flex items-baseline justify-between">
          <div className="font-semibold">Expected sales, next 14 days</div>
          <div className="text-sm text-stone-500">from {day(days[0].date)} · total <span className="font-semibold text-ink">{gbp(days.reduce((a, x) => a + x.p50, 0))}</span></div>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 w-full" role="img" aria-label="Expected sales per day for the next 14 days">
          <line x1={0} x2={W} y1={H - padB} y2={H - padB} stroke="#e7e5e4" />
          {days.map((x, i) => {
            const cx = i * bw + bw / 2, w = Math.min(22, bw * 0.55);
            const top = y(x.p50), h = H - padB - top;
            return (
              <g key={x.date}>
                <title>{`${weekday(x.date)} ${day(x.date)}: ${gbp(x.p50)} expected (likely ${gbp(x.p10)}–${gbp(x.p90)})`}</title>
                <rect x={cx - bw / 2} y={padT} width={bw} height={H - padT - padB} fill="transparent" />
                <line x1={cx} x2={cx} y1={y(x.p90)} y2={y(x.p10)} stroke="#d6d3d1" strokeWidth={2} />
                {h > 0 && <path d={`M${cx - w / 2},${H - padB} V${top + 4} Q${cx - w / 2},${top} ${cx - w / 2 + 4},${top} H${cx + w / 2 - 4} Q${cx + w / 2},${top} ${cx + w / 2},${top + 4} V${H - padB} Z`} fill={x.closed ? "#e7e5e4" : "#0b0b0b"} />}
                <text x={cx} y={H - padB + 14} textAnchor="middle" fontSize={10} fill="#78716c">{weekday(x.date).slice(0, 2)}</text>
                <text x={cx} y={H - padB + 27} textAnchor="middle" fontSize={9} fill="#a8a29e">{x.date.slice(8)}</text>
              </g>
            );
          })}
        </svg>
        <p className="mt-2 text-xs text-stone-500">Bars: expected sales. Grey lines: the likely range. Hover a day for figures.</p>
      </div>
    </Stage>
  );
}

function Finish({ d, id }: { d: DemoResult; id: DemoId }) {
  const leaks = d.insights.leaks.filter((l) => !l.summary).length;
  return (
    <div className="mx-auto max-w-3xl py-6 text-center">
      <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-ink">Demo complete</span>
      <h2 className="mt-5 text-5xl font-semibold tracking-tight">
        ProfitLens found <span className="relative whitespace-nowrap"><span className="relative z-10">{gbp(d.insights.totalLeakMonthly)} a month</span><span className="absolute inset-x-0 bottom-1 z-0 h-4 bg-brand" aria-hidden /></span> at stake for {DEMOS[id].name}.
      </h2>
      <p className="mx-auto mt-5 max-w-xl text-lg text-stone-600">
        {leaks} leaks, each with the change that fixes it{d.forecast.ok ? ", plus a forecast and a rota to match" : ""}. Your venue&apos;s exports would take the same few minutes.
      </p>
      <div className="mt-10 flex flex-col items-center gap-3">
        <Link href={`/pricing?from=${id}`} className="btn-accent px-8 py-4 text-lg">Start finding margins →</Link>
        <Link href="/demo" className="text-sm text-stone-500 hover:text-ink">or try another demo</Link>
      </div>
    </div>
  );
}
