"use client";

import { CheckoutElementsProvider, PaymentElement, useCheckout } from "@stripe/react-stripe-js/checkout";
import { loadStripe } from "@stripe/stripe-js";
import { useEffect, useState } from "react";
import { PLANS, unitPrice, YEARLY_MONTHS, type Interval, type PlanId } from "@/lib/plans";

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) : null;
const ORDER: PlanId[] = ["report", "starter", "pro"];
const money = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const appearance = {
  theme: "stripe" as const,
  variables: { colorPrimary: "#0b0b0b", colorText: "#0b0b0b", borderRadius: "10px", fontFamily: "Geist, system-ui, sans-serif", spacingUnit: "4px" },
};

interface Choice {
  plan: PlanId;
  interval: Interval;
  sites: number;
}

/**
 * Our payment page, in the spirit of Claude's upgrade page and Google's plan picker:
 * choose plan, billing period and sites on the left; review and pay on the right.
 */
export function CheckoutClient({ initialPlan, email, testMode }: { initialPlan: PlanId; email: string | null; testMode: boolean }) {
  const [choice, setChoice] = useState<Choice>({ plan: initialPlan, interval: "month", sites: 1 });
  const p = PLANS[choice.plan];
  const recurring = p.mode === "subscription";
  const unit = unitPrice(choice.plan, choice.interval);
  const qty = recurring ? choice.sites : 1;
  const total = unit * qty;

  // A fresh Stripe session for each choice (debounced while the site count is being clicked).
  const key = `${choice.plan}|${recurring ? choice.interval : "-"}|${qty}`;
  const [session, setSession] = useState<{ key: string; secret: string } | { key: string; error: string } | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan: choice.plan, interval: choice.interval, sites: qty }) });
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        setSession(r.ok && j.clientSecret ? { key, secret: j.clientSecret } : { key, error: j.error ?? "Checkout couldn't start. Please try again." });
      } catch {
        if (live) setSession({ key, error: "Couldn't reach the payment service. Check your connection and try again." });
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, choice.plan, choice.interval, qty]);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_440px]">
      {/* ---------- left: choose ---------- */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">Choose your plan</h1>
          <div className="inline-flex rounded-full border border-stone-200 bg-white p-1 text-sm" role="radiogroup" aria-label="Billing period">
            {(["month", "year"] as const).map((iv) => (
              <button
                key={iv}
                type="button"
                role="radio"
                aria-checked={choice.interval === iv}
                onClick={() => setChoice((c) => ({ ...c, interval: iv }))}
                className={`rounded-full px-4 py-1.5 font-medium transition ${choice.interval === iv ? "bg-ink text-white" : "text-stone-600 hover:text-ink"}`}
              >
                {iv === "month" ? "Monthly" : <>Yearly <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${choice.interval === iv ? "bg-brand text-ink" : "bg-brand-soft text-ink"}`}>2 months free</span></>}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 grid gap-3" role="radiogroup" aria-label="Plan">
          {ORDER.map((id) => {
            const q = PLANS[id];
            const on = choice.plan === id;
            const sub = q.mode === "subscription";
            const price = unitPrice(id, choice.interval);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChoice((c) => ({ ...c, plan: id }))}
                className={`relative flex items-center gap-4 rounded-2xl border-2 bg-white p-5 text-left transition ${on ? "border-ink shadow-lg" : "border-stone-200 hover:border-stone-400"}`}
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-ink" : "border-stone-300"}`} aria-hidden>{on && <span className="h-2.5 w-2.5 rounded-full bg-ink" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-semibold">
                    {q.name}
                    {id === "pro" && <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold">Most popular</span>}
                  </span>
                  <span className="block text-sm text-stone-500">{q.tagline}</span>
                </span>
                <span className="text-right">
                  <span className="block text-2xl font-semibold tabular-nums">{money(sub && choice.interval === "year" ? Math.round(price / 12) : price)}</span>
                  <span className="block text-xs text-stone-500">{sub ? (choice.interval === "year" ? `per site / month, ${money(price)} billed yearly` : "per site / month") : "one-off"}</span>
                </span>
              </button>
            );
          })}
        </div>

        {recurring && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5">
            <div>
              <div className="font-semibold">Number of sites</div>
              <div className="text-sm text-stone-500">Each venue with its own till. Change it any time.</div>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-stone-200 p-1">
              <button type="button" aria-label="One site fewer" disabled={choice.sites <= 1} onClick={() => setChoice((c) => ({ ...c, sites: Math.max(1, c.sites - 1) }))} className="h-9 w-9 rounded-lg text-lg hover:bg-stone-100 disabled:opacity-30">−</button>
              <span className="w-10 text-center text-lg font-semibold tabular-nums" aria-live="polite">{choice.sites}</span>
              <button type="button" aria-label="One site more" disabled={choice.sites >= 20} onClick={() => setChoice((c) => ({ ...c, sites: Math.min(20, c.sites + 1) }))} className="h-9 w-9 rounded-lg text-lg hover:bg-stone-100 disabled:opacity-30">+</button>
            </div>
          </div>
        )}

        <div className="mt-5 rounded-2xl bg-[#f3efe6] p-5">
          <div className="text-sm font-semibold">Included in {p.name}</div>
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {p.features.map((f) => (
              <li key={f} className="flex gap-2"><span className="font-bold">✓</span>{f}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- right: pay ---------- */}
      <section className="h-fit rounded-3xl border border-stone-200 bg-white p-6 shadow-sm lg:sticky lg:top-24">
        <h2 className="text-lg font-semibold">Order summary</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-stone-600">TrueMargin {p.name}{recurring ? ` × ${qty} site${qty > 1 ? "s" : ""}` : ""}</dt>
            <dd className="tabular-nums">{money(total)}</dd>
          </div>
          {recurring && <div className="flex justify-between gap-4 text-xs text-stone-500"><dt>{money(unit)} per site, billed {choice.interval === "year" ? "yearly" : "monthly"}</dt>{choice.interval === "year" && <dd>you save {money(PLANS[choice.plan].price * (12 - YEARLY_MONTHS) * qty)}</dd>}</div>}
          <div className="flex justify-between gap-4 border-t border-stone-200 pt-3 text-base font-semibold">
            <dt>Total due today</dt>
            <dd className="tabular-nums">{money(total)}</dd>
          </div>
        </dl>

        {testMode && (
          <p className="mt-4 rounded-xl bg-brand-soft p-3 text-xs text-ink">
            <span className="font-semibold">Test mode</span> — no real money moves. Card <span className="font-mono">4242 4242 4242 4242</span>, any future date, any CVC.
          </p>
        )}

        <div className="mt-5">
          {!stripePromise ? (
            <p className="text-sm text-stone-600">Payments aren&apos;t switched on for this copy of TrueMargin yet.</p>
          ) : !session || session.key !== key ? (
            <PaymentSkeleton />
          ) : "error" in session ? (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p>{session.error}</p>
              <button className="btn-ghost" onClick={() => setChoice((c) => ({ ...c }))}>Try again</button>
            </div>
          ) : (
            <CheckoutElementsProvider key={session.key} stripe={stripePromise} options={{ clientSecret: session.secret, elementsOptions: { appearance } }}>
              <PayForm email={email} label={recurring ? `Subscribe · ${money(total)}/${choice.interval === "year" ? "year" : "month"}` : `Pay ${money(total)}`} renewal={recurring ? `${money(total)} every ${choice.interval}` : null} />
            </CheckoutElementsProvider>
          )}
        </div>
      </section>
    </div>
  );
}

function PaymentSkeleton() {
  return (
    <div className="space-y-3" aria-busy>
      <div className="h-11 animate-pulse rounded-lg bg-stone-100" />
      <div className="h-11 animate-pulse rounded-lg bg-stone-100" />
      <div className="grid grid-cols-2 gap-3"><div className="h-11 animate-pulse rounded-lg bg-stone-100" /><div className="h-11 animate-pulse rounded-lg bg-stone-100" /></div>
      <div className="h-12 animate-pulse rounded-lg bg-stone-200" />
    </div>
  );
}

function PayForm({ email, label, renewal }: { email: string | null; label: string; renewal: string | null }) {
  const state = useCheckout();
  const [typedEmail, setTypedEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.type === "loading") return <PaymentSkeleton />;
  if (state.type === "error") return <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{state.error.message}</p>;
  const { checkout } = state;
  const needsEmail = !checkout.email && !email;

  const pay = async () => {
    setBusy(true);
    setError(null);
    const r = await checkout.confirm(needsEmail ? { email: typedEmail } : undefined);
    // On success Stripe sends the customer to our return page; we only get here on an error.
    if (r.type === "error") setError(r.error.message);
    setBusy(false);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void pay();
      }}
      className="space-y-4"
    >
      {needsEmail ? (
        <label className="block text-sm">
          <span className="font-medium">Email for receipts</span>
          <input className="input mt-1 w-full" type="email" required value={typedEmail} onChange={(e) => setTypedEmail(e.target.value)} autoComplete="email" />
        </label>
      ) : (
        <p className="text-sm text-stone-600">Receipts go to <span className="font-medium text-ink">{checkout.email ?? email}</span></p>
      )}
      <PaymentElement options={{ layout: { type: "accordion", defaultCollapsed: false, spacedAccordionItems: false } }} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      <button type="submit" className="btn-accent w-full py-3.5 text-base" disabled={busy || !checkout.canConfirm}>
        {busy ? "Processing…" : label}
      </button>
      <p className="text-center text-xs leading-relaxed text-stone-500">
        {renewal ? <>Renews automatically at {renewal} until you cancel. Cancel any time from Plan &amp; billing. </> : null}
        Payments are processed securely by Stripe; TrueMargin never sees your card details.
      </p>
    </form>
  );
}
