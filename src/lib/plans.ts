/** What TrueMargin sells. Prices in pence (GBP); subscriptions are per site, per month. */
export const PLANS = {
  report: {
    name: "Profit Leak Report",
    price: 4900,
    mode: "payment" as const,
    cadence: "one-off",
    tagline: "Find out what's leaking, once.",
    features: ["Upload 8+ weeks of till and rota exports", "Every money leak with £/month at stake", "Profit by hour and by site", "A plain-English action list", "Results stay in your workspace"],
  },
  starter: {
    name: "Starter",
    price: 2900,
    mode: "subscription" as const,
    cadence: "per site / month",
    tagline: "Keep an eye on margins every week.",
    features: ["Everything in the report, updated weekly", "Weekly sales, wages % and profit vs last week", "Supplier price rises and waste", "Remembered layouts: upload in one click", "Founding-member price, normally £49"],
  },
  pro: {
    name: "Pro",
    price: 7900,
    mode: "subscription" as const,
    cadence: "per site / month",
    tagline: "Forecast demand and staff to it.",
    features: ["Everything in Starter", "14-day demand forecast with weather and local events", "A rota built from the forecast", "AI reading of any till or rota export", "Forecast accuracy checked every week"],
  },
} as const;

export type PlanId = keyof typeof PLANS;
export type Interval = "month" | "year";

/** Yearly billing: pay for 10 months, get 12. */
export const YEARLY_MONTHS = 10;

/** Price in pence for one site (or the one-off report) for the chosen billing period. */
export function unitPrice(plan: PlanId, interval: Interval) {
  const p = PLANS[plan];
  return p.mode === "subscription" && interval === "year" ? p.price * YEARLY_MONTHS : p.price;
}
export const isPlan = (s: string): s is PlanId => s in PLANS;
export const priceLabel = (pence: number) => `£${(pence / 100).toFixed(pence % 100 ? 2 : 0)}`;
