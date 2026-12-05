import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CheckoutClient } from "@/components/CheckoutClient";
import { paymentsEnabled, paymentsTestMode } from "@/lib/billing";
import { isPlan, PLANS } from "@/lib/plans";
import { currentUser, readOwnWorkspace } from "@/lib/store";

export const metadata = { title: "Checkout — ProfitLens" };

export default function Checkout(props: PageProps<"/checkout/[plan]">) {
  return (
    <div className="bg-[#fafaf7]">
      <div className="mx-auto max-w-6xl px-5 py-10">
        <Link href="/pricing" className="text-sm text-stone-500 hover:text-ink">← Back to plans</Link>
        <div className="mt-4">
          <Suspense fallback={<div className="h-[560px] animate-pulse rounded-3xl bg-stone-100" />}>
            <CheckoutView params={props.params} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function CheckoutView({ params }: { params: PageProps<"/checkout/[plan]">["params"] }) {
  await connection();
  const { plan } = await params;
  if (!isPlan(plan)) notFound();
  const [user, ws] = await Promise.all([currentUser(), readOwnWorkspace()]);
  const current = ws.billing && ws.billing.status !== "canceled" ? ws.billing : null;

  if (!paymentsEnabled()) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-stone-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-semibold">Checkout is almost ready</h1>
        <p className="mt-2 text-stone-600">Payments haven&apos;t been switched on for this copy of ProfitLens yet. Please check back soon.</p>
      </div>
    );
  }
  return (
    <>
      {current && (
        <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          You already have ProfitLens {PLANS[current.plan].name} ({current.status}). To change sites or plan without paying twice, use <Link className="link" href="/billing">Plan &amp; billing</Link>.
        </p>
      )}
      <CheckoutClient initialPlan={plan} email={user?.email || null} testMode={paymentsTestMode()} />
    </>
  );
}
