import Stripe from "stripe";
import { PLANS, unitPrice, type Interval, type PlanId } from "./plans";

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
  interval?: Interval;
  sites: number;
  status: string; // Stripe subscription status, or "paid" for the one-off report
  customerId: string | null;
  subscriptionId: string | null;
  sessionId: string;
  since: string;
}

/**
 * A Checkout Session for our own payment page (`ui_mode: "elements"`): we draw the plan picker
 * and order summary, Stripe's Payment Element collects the payment. Payment methods aren't
 * hard-coded — Stripe offers every method switched on in the Dashboard that suits the customer,
 * currency and plan (cards, Apple Pay, Google Pay, Link, PayPal, Bacs Direct Debit, Klarna …).
 */
export async function createCheckout(plan: PlanId, opts: { interval: Interval; sites: number; origin: string; userId: string | null; email: string | null }) {
  const p = PLANS[plan];
  const recurring = p.mode === "subscription";
  const interval: Interval = recurring ? opts.interval : "month";
  const sites = recurring ? Math.min(20, Math.max(1, Math.round(opts.sites))) : 1;
  const session = await stripe().checkout.sessions.create({
    ui_mode: "elements",
    mode: p.mode,
    line_items: [
      {
        quantity: sites,
        price_data: {
          currency: "gbp",
          unit_amount: unitPrice(plan, interval),
          product_data: { name: `TrueMargin ${p.name}`, description: recurring ? `Per site, billed ${interval === "year" ? "yearly" : "monthly"}` : p.tagline },
          ...(recurring ? { recurring: { interval } } : {}),
        },
      },
    ],
    ...(opts.email ? { customer_email: opts.email } : {}),
    ...(recurring ? {} : { customer_creation: "always" as const }),
    client_reference_id: opts.userId ?? "local",
    metadata: { plan, interval, sites: String(sites) },
    ...(recurring ? { subscription_data: { metadata: { plan, interval, sites: String(sites) } } } : {}),
    billing_address_collection: "auto",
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
          interval: s.metadata?.interval === "year" ? "year" : "month",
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
