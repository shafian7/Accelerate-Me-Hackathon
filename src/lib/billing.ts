import Stripe from "stripe";
import { PLANS, type PlanId } from "./plans";

/** Stripe is optional: without keys the pricing page still shows, and checkout explains what's missing. */
export const paymentsEnabled = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
export const paymentsTestMode = () => (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_");

let client: Stripe | null = null;
export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Payments aren't set up: STRIPE_SECRET_KEY is missing.");
  return (client ??= new Stripe(process.env.STRIPE_SECRET_KEY));
}

export interface Billing {
  plan: PlanId;
  sites: number;
  status: string; // Stripe subscription status, or "paid" for the one-off report
  customerId: string | null;
  subscriptionId: string | null;
  sessionId: string;
  since: string;
}

/**
 * Embedded Checkout session. Payment methods aren't hard-coded: Checkout shows every method
 * switched on in the Stripe Dashboard that suits the customer, the currency and the plan
 * (cards, Apple Pay, Google Pay, Link, PayPal, Bacs Direct Debit, Klarna for one-off …).
 */
export async function createCheckout(plan: PlanId, opts: { origin: string; userId: string | null; email: string | null }) {
  const p = PLANS[plan];
  const recurring = p.mode === "subscription";
  const session = await stripe().checkout.sessions.create({
    ui_mode: "embedded_page",
    mode: p.mode,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "gbp",
          unit_amount: p.price,
          product_data: { name: `ProfitLens ${p.name}`, description: p.tagline },
          ...(recurring ? { recurring: { interval: "month" as const } } : {}),
        },
        // Subscriptions are per site: let the owner set how many venues.
        ...(recurring ? { adjustable_quantity: { enabled: true, minimum: 1, maximum: 20 } } : {}),
      },
    ],
    ...(opts.email ? { customer_email: opts.email } : {}),
    ...(recurring ? {} : { customer_creation: "always" as const }),
    client_reference_id: opts.userId ?? "local",
    metadata: { plan },
    ...(recurring ? { subscription_data: { metadata: { plan } } } : {}),
    billing_address_collection: "auto",
    allow_promotion_codes: true,
    return_url: `${opts.origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  });
  if (!session.client_secret) throw new Error("Stripe didn't return a checkout secret.");
  return session.client_secret;
}

/** After Checkout: confirm with Stripe (never trust the URL alone) and describe what was bought. */
export async function confirmCheckout(sessionId: string, userId: string | null) {
  const s = await stripe().checkout.sessions.retrieve(sessionId, { expand: ["subscription", "line_items"] });
  if ((s.client_reference_id ?? "local") !== (userId ?? "local")) throw new Error("This payment belongs to a different account.");
  const plan = (s.metadata?.plan ?? "") as PlanId;
  const sub = typeof s.subscription === "object" && s.subscription ? s.subscription : null;
  const billing: Billing | null =
    s.status === "complete" && plan in PLANS
      ? {
          plan,
          sites: s.line_items?.data[0]?.quantity ?? 1,
          status: sub ? sub.status : s.payment_status === "paid" ? "paid" : s.payment_status,
          customerId: typeof s.customer === "string" ? s.customer : s.customer?.id ?? null,
          subscriptionId: sub?.id ?? null,
          sessionId: s.id,
          since: new Date().toISOString(),
        }
      : null;
  return { status: s.status, paymentStatus: s.payment_status, email: s.customer_details?.email ?? null, amount: s.amount_total, billing };
}

/** Stripe's hosted page where a subscriber changes card, sites or cancels. */
export async function portalUrl(customerId: string, origin: string) {
  const p = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: `${origin}/billing` });
  return p.url;
}
