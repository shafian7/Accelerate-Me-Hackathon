import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { paymentsEnabled, stripe } from "@/lib/billing";
import { day } from "@/lib/format";
import { PLANS, priceLabel } from "@/lib/plans";
import { readOwnWorkspace } from "@/lib/store";

export const metadata = { title: "Plan & billing — TrueMargin" };

const STATUS: Record<string, string> = { active: "Active", trialing: "Trial", past_due: "Payment overdue", canceled: "Cancelled", incomplete: "Awaiting payment", unpaid: "Unpaid", paid: "Paid", processing: "Processing" };

export default function Billing(props: PageProps<"/billing">) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Plan &amp; billing</h1>
      <Suspense fallback={<div className="card h-40 animate-pulse" />}>
        <Current searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Current({ searchParams }: { searchParams: PageProps<"/billing">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const b = (await readOwnWorkspace()).billing;
  if (!b) {
    return (
      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="label">Current plan</div>
          <div className="mt-1 text-xl font-semibold">Free preview</div>
          <p className="text-sm text-stone-600">Pick a plan to keep tracking your margins every week.</p>
        </div>
        <Link href="/pricing" className="btn-accent">See plans →</Link>
      </section>
    );
  }
  // Read the live status from Stripe so cancellations and renewals show up straight away.
  let status = b.status;
  let renews: string | null = null;
  let cancelAtEnd = false;
  if (b.subscriptionId && paymentsEnabled()) {
    try {
      const sub = await stripe().subscriptions.retrieve(b.subscriptionId);
      status = sub.status;
      cancelAtEnd = sub.cancel_at_period_end;
      const end = sub.items.data[0]?.current_period_end;
      renews = end ? new Date(end * 1000).toISOString().slice(0, 10) : null;
    } catch (e) {
      console.error("billing status", e);
    }
  }
  const p = PLANS[b.plan];
  return (
    <section className="card space-y-4">
      {sp.portal && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The billing portal isn&apos;t available right now. Please try again shortly.</p>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="label">Current plan</div>
          <div className="mt-1 flex items-center gap-2 text-xl font-semibold">
            TrueMargin {p.name}
            <span className={`pill ${status === "active" || status === "paid" || status === "trialing" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{STATUS[status] ?? status}</span>
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {priceLabel(p.price)} {p.cadence}
            {p.mode === "subscription" && ` · ${b.sites} site${b.sites > 1 ? "s" : ""}`}
            {renews && (cancelAtEnd ? ` · ends ${day(renews, true)}` : ` · renews ${day(renews, true)}`)}
            {` · since ${day(b.since.slice(0, 10), true)}`}
          </p>
        </div>
        <div className="flex gap-2">
          {b.customerId && (
            <form action="/api/billing/portal" method="post">
              <button className="btn">Manage billing</button>
            </form>
          )}
          <Link href="/pricing" className="btn-ghost">Change plan</Link>
        </div>
      </div>
      <p className="text-xs text-stone-500">Manage billing opens Stripe&apos;s secure portal: update your card or Direct Debit, change the number of sites, download invoices or cancel.</p>
    </section>
  );
}
