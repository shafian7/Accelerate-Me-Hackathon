import Link from "next/link";
import { Suspense } from "react";
import { DEMOS, isDemo } from "@/lib/demo";
import { PLANS, priceLabel, type PlanId } from "@/lib/plans";

export const metadata = { title: "Pricing — TrueMargin" };

const ORDER: PlanId[] = ["report", "starter", "pro"];
const FEATURED: PlanId = "pro";

const METHODS = ["Visa & Mastercard", "Amex", "Apple Pay", "Google Pay", "Link", "PayPal", "Bacs Direct Debit", "Klarna (report)"];

const FAQ = [
  ["What counts as a site?", "Each venue with its own till. Two cafés on one Square account are two sites — you choose how many at checkout and can change it any time."],
  ["Can I cancel?", "Yes. Monthly plans can be cancelled or changed from Plan & billing whenever you like."],
  ["Is my data safe?", "Your files are private to your account and staff names are only kept as anonymous codes. Payments are handled by Stripe — we never see your card."],
  ["Do I need integrations?", "No. Export a CSV or Excel file from your till, rota and accounts and drop it in. TrueMargin remembers the layout, so next week is one click."],
];

export default function Pricing(props: PageProps<"/pricing">) {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pt-16 text-center">
        <Suspense fallback={null}>
          <FromDemo searchParams={props.searchParams} />
        </Suspense>
        <h1 className="text-5xl font-semibold tracking-tight">Simple pricing, per site</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-stone-600">Start with a one-off report, or track your margins every week. Cancel any time.</p>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-5 py-12 md:grid-cols-3">
        {ORDER.map((id) => {
          const p = PLANS[id];
          const featured = id === FEATURED;
          return (
            <div key={id} className={`relative flex flex-col rounded-3xl p-7 ${featured ? "bg-ink text-white shadow-2xl md:-translate-y-3" : "border border-stone-200 bg-white"}`}>
              {featured && <span className="absolute -top-3 left-7 rounded-full bg-brand px-3 py-1 text-xs font-bold text-ink">Most popular</span>}
              <h2 className="text-xl font-semibold">{p.name}</h2>
              <p className={`mt-1 text-sm ${featured ? "text-stone-400" : "text-stone-500"}`}>{p.tagline}</p>
              <div className="mt-6 flex items-baseline gap-2">
                <span className="text-5xl font-semibold tracking-tight">{priceLabel(p.price)}</span>
                <span className={`text-sm ${featured ? "text-stone-400" : "text-stone-500"}`}>{p.cadence}</span>
              </div>
              <ul className="mt-6 flex-1 space-y-3 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <svg viewBox="0 0 20 20" className={`mt-0.5 h-4 w-4 shrink-0 ${featured ? "text-brand" : "text-ink"}`} fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden><path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span className={featured ? "text-stone-200" : "text-stone-700"}>{f}</span>
                  </li>
                ))}
              </ul>
              <Link href={`/checkout/${id}`} className={`mt-8 ${featured ? "btn-accent" : "btn"} py-3 text-base`}>
                {p.mode === "payment" ? "Get the report" : "Start finding margins"} →
              </Link>
            </div>
          );
        })}
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-8 text-center">
        <div className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Pay your way · secured by Stripe</div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {METHODS.map((m) => <span key={m} className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm font-medium text-stone-700">{m}</span>)}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-16">
        <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
        <div className="mt-6 divide-y divide-stone-200 border-y border-stone-200">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
                {q}
                <span className="grid h-6 w-6 place-items-center rounded-full bg-stone-100 text-stone-600 transition group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-2 text-stone-600">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}

async function FromDemo({ searchParams }: { searchParams: PageProps<"/pricing">["searchParams"] }) {
  const from = (await searchParams).from;
  if (typeof from !== "string" || !isDemo(from)) return null;
  return (
    <div className="mx-auto mb-8 inline-flex items-center gap-2 rounded-full bg-brand-soft px-4 py-2 text-sm text-ink">
      <span className="h-2 w-2 rounded-full bg-brand ring-2 ring-brand/40" />
      You&apos;ve seen what TrueMargin found for {DEMOS[from].name}. Pick a plan to run it on your venue.
    </div>
  );
}
