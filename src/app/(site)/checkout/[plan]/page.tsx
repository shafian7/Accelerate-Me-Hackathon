import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CheckoutForm } from "@/components/CheckoutForm";
import { paymentsEnabled, paymentsTestMode } from "@/lib/billing";
import { isPlan, PLANS, priceLabel } from "@/lib/plans";
import { readWorkspace } from "@/lib/store";

export const metadata = { title: "Checkout — ProfitLens" };

export default function Checkout(props: PageProps<"/checkout/[plan]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-5 py-16"><div className="h-96 animate-pulse rounded-2xl bg-stone-100" /></div>}>
      <CheckoutView params={props.params} />
    </Suspense>
  );
}

async function CheckoutView({ params }: { params: PageProps<"/checkout/[plan]">["params"] }) {
  await connection();
  const { plan } = await params;
  if (!isPlan(plan)) notFound();
  const p = PLANS[plan];
  const current = (await readWorkspace()).billing;

  return (
    <div className="bg-[#fafaf7]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[380px_1fr]">
        <aside className="space-y-5">
          <Link href="/pricing" className="text-sm text-stone-500 hover:text-ink">← Change plan</Link>
          <div className="rounded-3xl bg-ink p-7 text-white">
            <div className="text-xs font-semibold tracking-wide text-stone-400 uppercase">You&apos;re buying</div>
            <h1 className="mt-2 text-2xl font-semibold">ProfitLens {p.name}</h1>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-4xl font-semibold text-brand">{priceLabel(p.price)}</span>
              <span className="text-sm text-stone-400">{p.cadence}</span>
            </div>
            <ul className="mt-6 space-y-2.5 text-sm text-stone-300">
              {p.features.map((f) => <li key={f} className="flex gap-2"><span className="text-brand">✓</span>{f}</li>)}
            </ul>
            {p.mode === "subscription" && <p className="mt-6 border-t border-white/10 pt-4 text-xs text-stone-400">Set the number of sites in the form. Billed monthly; cancel or change any time from Plan &amp; billing.</p>}
          </div>
          {current && current.status !== "canceled" && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">You already have {PLANS[current.plan].name} ({current.status}). To change it, use <Link className="link" href="/billing">Plan &amp; billing</Link>.</p>
          )}
          <p className="flex items-center gap-2 text-xs text-stone-500">
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 6 0v3" /></svg>
            Payments are processed securely by Stripe. ProfitLens never sees your card details.
          </p>
        </aside>

        <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-6">
          {paymentsTestMode() && (
            <div className="mb-4 rounded-xl bg-brand-soft p-3 text-sm text-ink">
              <span className="font-semibold">Test mode</span> — no real money moves. Use card <span className="font-mono">4242 4242 4242 4242</span>, any future date and any CVC.
            </div>
          )}
          {paymentsEnabled() ? (
            <CheckoutForm plan={plan} />
          ) : (
            <div className="space-y-2 p-6 text-center">
              <h2 className="text-xl font-semibold">Checkout is almost ready</h2>
              <p className="text-stone-600">Payments haven&apos;t been switched on for this copy of ProfitLens yet. Please check back soon.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
