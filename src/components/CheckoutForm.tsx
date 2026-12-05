"use client";

import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useCallback, useState } from "react";

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) : null;

/** Stripe's embedded payment form: cards, wallets, PayPal, Direct Debit … rendered on our page. */
export function CheckoutForm({ plan }: { plan: string }) {
  const [error, setError] = useState<string | null>(null);
  const fetchClientSecret = useCallback(async () => {
    const r = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.clientSecret) {
      setError(j.error ?? "Checkout couldn't start. Please try again.");
      throw new Error(j.error ?? "checkout failed");
    }
    return j.clientSecret as string;
  }, [plan]);

  if (!stripePromise) return <p className="text-sm text-stone-600">Payments aren&apos;t switched on for this copy of ProfitLens yet.</p>;
  if (error)
    return (
      <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <p>{error}</p>
        <button className="btn-ghost" onClick={() => location.reload()}>Try again</button>
      </div>
    );
  return (
    <div id="checkout" className="min-h-[480px]">
      <EmbeddedCheckoutProvider stripe={stripePromise} options={{ fetchClientSecret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}
