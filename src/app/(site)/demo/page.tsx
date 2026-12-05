import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardMock } from "@/components/DashboardMock";
import { DEMOS, loadDemo, type DemoId } from "@/lib/demo";

export const metadata = { title: "Demos — ProfitLens" };

const COVER = [
  { title: "Your exports go in", body: "The real sample files — till, rota, bills, invoices — read exactly the way yours would be." },
  { title: "Headline figures", body: "Last week's sales, wages % and profit against the week before and the 4-week average." },
  { title: "Where money leaks", body: "Every leak ranked by £/month at stake, with the change that fixes it." },
  { title: "Forecast & rota", body: "Next week's demand, the likely range, and the staff hours that match it." },
];

export default function DemoPicker() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pt-16 pb-10 text-center">
        <h1 className="text-5xl font-semibold tracking-tight">Choose a venue to simulate</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">Each demo runs real sample exports through ProfitLens — the same reading, analysis and forecasting your files would get. No sign-up, nothing stored.</p>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-5 pb-20 md:grid-cols-3">
        {(Object.keys(DEMOS) as DemoId[]).map((id) => (
          <Link key={id} href={`/try/${id}`} prefetch={false} className="group flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white transition hover:-translate-y-1 hover:border-ink hover:shadow-xl">
            <div className="bg-[#f3efe6] p-5">
              <Suspense fallback={<div className="h-44 animate-pulse rounded-xl bg-stone-200/70" />}>
                <Thumb id={id} />
              </Suspense>
            </div>
            <div className="flex flex-1 flex-col p-6">
              <div className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{DEMOS[id].kind}</div>
              <h2 className="mt-1 text-xl font-semibold">{DEMOS[id].name}</h2>
              <p className="mt-2 text-sm text-stone-600">{DEMOS[id].blurb}</p>
              <ul className="mt-4 mb-6 space-y-1.5 text-sm">
                {DEMOS[id].shows.map((s) => (
                  <li key={s} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand ring-2 ring-brand/30" />{s}</li>
                ))}
              </ul>
              <span className="btn-accent mt-auto self-start">Start simulation →</span>
            </div>
          </Link>
        ))}
      </section>

      <section className="bg-[#fafaf7]">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-center text-4xl font-semibold tracking-tight">What the demo covers</h2>
          <div className="mt-12 grid gap-8 md:grid-cols-4">
            {COVER.map((c, i) => (
              <div key={c.title}>
                <div className="grid h-9 w-9 place-items-center rounded-full bg-ink text-sm font-semibold text-brand">{i + 1}</div>
                <h3 className="mt-4 text-lg font-semibold">{c.title}</h3>
                <p className="mt-1 text-stone-600">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

async function Thumb({ id }: { id: DemoId }) {
  await connection();
  const d = await loadDemo(id).catch(() => null);
  return d ? <DashboardMock d={d} compact /> : <div className="h-44 rounded-xl bg-stone-200/70" />;
}
