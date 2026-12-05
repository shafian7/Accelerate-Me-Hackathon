import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { confirmCheckout } from "@/lib/billing";
import { gbp } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { currentUser, updateOwnWorkspace } from "@/lib/store";

export const metadata = { title: "Payment — ProfitLens" };

export default function CheckoutReturn(props: PageProps<"/checkout/return">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-xl px-5 py-24 text-center text-stone-500">Confirming your payment…</div>}>
      <Result searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Result({ searchParams }: { searchParams: PageProps<"/checkout/return">["searchParams"] }) {
  await connection();
  const id = (await searchParams).session_id;
  if (typeof id !== "string" || !id.startsWith("cs_")) return <Problem text="We couldn't find that payment." />;

  let r: Awaited<ReturnType<typeof confirmCheckout>>;
  try {
    const user = await currentUser();
    r = await confirmCheckout(id, user?.id ?? null);
  } catch (e) {
    console.error("checkout return", e);
    return <Problem text="We couldn't confirm this payment with Stripe." />;
  }
  if (r.status === "open") return <Problem text="The payment wasn't completed." retry />;
  if (!r.billing) return <Problem text="Your payment is still being processed. We'll email you when it's done." />;

  const b = r.billing;
  await updateOwnWorkspace((ws) => {
    ws.billing = b;
  });
  const p = PLANS[b.plan];
  const pending = b.status === "incomplete" || b.status === "unpaid" || b.status === "processing";
  return (
    <div className="mx-auto max-w-2xl px-5 py-20 text-center">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand text-3xl text-ink" aria-hidden>✓</div>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">{pending ? "Payment received — confirming" : "You're in. Let's find your margins."}</h1>
      <p className="mt-4 text-lg text-stone-600">
        ProfitLens {p.name}
        {p.mode === "subscription" ? ` for ${b.sites} site${b.sites > 1 ? "s" : ""}` : ""}
        {r.amount !== null ? ` · ${gbp(r.amount / 100)}${p.mode === "subscription" ? " a month" : ""}` : ""}.
        {r.email ? ` A receipt is on its way to ${r.email}.` : ""}
      </p>
      {pending && <p className="mt-2 text-sm text-stone-500">Bank payments like Direct Debit can take a few days to clear; you can start using ProfitLens now.</p>}
      <div className="mt-10 flex flex-wrap justify-center gap-3">
        <Link href="/upload" className="btn-accent px-6 py-3 text-base">Upload your first exports →</Link>
        <Link href="/workspace" className="btn-ghost px-6 py-3 text-base">Go to your workspace</Link>
      </div>
    </div>
  );
}

function Problem({ text, retry }: { text: string; retry?: boolean }) {
  return (
    <div className="mx-auto max-w-xl px-5 py-24 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{text}</h1>
      <p className="mt-3 text-stone-600">Nothing has been charged unless you received a receipt from Stripe.</p>
      <div className="mt-8 flex justify-center gap-3">
        {retry && <Link href="/pricing" className="btn-accent">Try again</Link>}
        <Link href="/billing" className="btn-ghost">Plan &amp; billing</Link>
      </div>
    </div>
  );
}
