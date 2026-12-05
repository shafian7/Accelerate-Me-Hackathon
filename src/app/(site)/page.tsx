import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardMock } from "@/components/DashboardMock";
import { DEMOS, loadDemo, type DemoId } from "@/lib/demo";
import { gbp } from "@/lib/format";

export const metadata = { title: "TrueMargin — find the margin hiding in your till data" };

const SOURCES = ["Square", "Lightspeed", "Toast", "SumUp", "Deputy", "Rotaready", "Planday", "Xero", "Excel / CSV"];

const FEATURES = [
  { title: "Money leaks, in pounds", body: "Discounts nobody approved, hours that lose money, delivery commission, campaigns that don't pay — each with £/month at stake and what to do.", icon: "£" },
  { title: "Profit by hour and site", body: "See which trading windows cover their wages and stock, and which quietly cost you every week.", icon: "◷" },
  { title: "Forecast & rota", body: "A 14-day demand forecast trained on your own sales, weather and local events — and the rota that fits it.", icon: "↗" },
];

const STEPS = [
  { n: "01", title: "Drop in your exports", body: "Till, rota, bills, supplier invoices — whatever layout your systems give you. No integrations to set up." },
  { n: "02", title: "We read every column", body: "TrueMargin recognises common exports and maps the rest automatically. Weekly uploads join one history." },
  { n: "03", title: "Fix what's leaking", body: "A short action list ranked by money at stake, then a weekly check on whether it worked." },
];

export default function Welcome() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="absolute -top-40 -right-40 h-[520px] w-[520px] rounded-full bg-brand/30 blur-3xl" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pt-16 pb-20 md:grid-cols-[1.05fr_1fr] md:pt-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-medium text-stone-700">
              <span className="h-1.5 w-1.5 rounded-full bg-brand ring-2 ring-brand/40" /> For UK cafés, restaurants & bars
            </span>
            <h1 className="mt-5 text-5xl leading-[1.04] font-semibold tracking-tight text-ink md:text-6xl">
              Find the margin hiding in your <span className="relative whitespace-nowrap"><span className="relative z-10">till data</span><span className="absolute inset-x-0 bottom-1 z-0 h-4 bg-brand" aria-hidden /></span>.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-stone-600">
              Upload the exports you already have. TrueMargin shows where your venue loses money — by hour, by shift, by dish and by campaign — and tells you what to change this week.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/demo" className="btn-accent px-6 py-3 text-base">Try a live demo <span aria-hidden>→</span></Link>
              <Link href="/pricing" className="btn-ghost px-6 py-3 text-base">See pricing</Link>
            </div>
            <p className="mt-4 text-sm text-stone-500">No integrations · No card needed for the demo · Your data stays private</p>
          </div>
          <Suspense fallback={<div className="h-[380px] animate-pulse rounded-2xl bg-stone-100" />}>
            <HeroMock />
          </Suspense>
        </div>
      </section>

      <section className="border-y border-stone-200 bg-[#fafaf7]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-3 px-5 py-6 text-sm font-semibold text-stone-500">
          <span className="text-xs font-medium tracking-wide text-stone-400 uppercase">Reads exports from</span>
          {SOURCES.map((s) => <span key={s}>{s}</span>)}
        </div>
      </section>

      <section id="product" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24">
        <h2 className="max-w-2xl text-4xl font-semibold tracking-tight">Everything an owner needs to protect margin — nothing they don&apos;t.</h2>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-stone-200 p-6 transition-shadow hover:shadow-lg">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand text-xl font-bold text-ink">{f.icon}</span>
              <h3 className="mt-5 text-xl font-semibold">{f.title}</h3>
              <p className="mt-2 text-stone-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="scroll-mt-16 bg-ink text-white">
        <div className="mx-auto max-w-6xl px-5 py-24">
          <h2 className="text-4xl font-semibold tracking-tight">From export to action in minutes</h2>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="border-t border-white/15 pt-6">
                <div className="font-mono text-sm text-brand">{s.n}</div>
                <h3 className="mt-3 text-xl font-semibold">{s.title}</h3>
                <p className="mt-2 text-stone-400">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-4xl font-semibold tracking-tight">See it on a real venue</h2>
            <p className="mt-2 text-lg text-stone-600">Pick a venue and walk through what TrueMargin finds — no sign-up.</p>
          </div>
          <Link href="/demo" className="btn">All demos →</Link>
        </div>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {(Object.keys(DEMOS) as DemoId[]).map((id) => (
            <Link key={id} href={`/try/${id}`} prefetch={false} className="group rounded-2xl border border-stone-200 p-6 transition hover:-translate-y-0.5 hover:border-ink hover:shadow-lg">
              <div className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{DEMOS[id].kind}</div>
              <div className="mt-2 text-xl font-semibold">{DEMOS[id].name}</div>
              <p className="mt-2 text-sm text-stone-600">{DEMOS[id].blurb}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold underline decoration-brand decoration-2 underline-offset-4 group-hover:decoration-ink">Start simulation →</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="px-5 pb-24">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 rounded-3xl bg-brand px-8 py-12 md:flex-row md:items-center md:px-12">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-ink">Start finding margins this week.</h2>
            <p className="mt-2 text-ink/75">One-off report from £49, or weekly tracking from £29 per site a month.</p>
          </div>
          <Link href="/pricing" className="btn px-6 py-3 text-base">See plans →</Link>
        </div>
      </section>
    </>
  );
}

async function HeroMock() {
  await connection();
  const d = await loadDemo("cafe").catch(() => null);
  if (!d) return null;
  return (
    <div className="relative">
      <DashboardMock d={d} />
      <div className="absolute -bottom-5 -left-4 hidden rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-xl sm:block">
        <div className="text-[11px] font-semibold tracking-wide text-stone-500 uppercase">Found in 6 weeks of data</div>
        <div className="text-xl font-semibold tabular-nums">{gbp(d.insights.totalLeakMonthly)}<span className="text-sm font-medium text-stone-500"> / month</span></div>
      </div>
    </div>
  );
}
