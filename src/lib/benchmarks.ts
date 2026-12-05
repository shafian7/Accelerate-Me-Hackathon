/**
 * Benchmarks used by the analytics, with the public sources behind each default.
 * Client-safe (no Node imports): the workspace page shows these to the owner,
 * who can override any value for their own venue.
 */

export type BusinessType = "cafe" | "restaurant" | "bar" | "takeaway";

export interface Benchmarks {
  cogsPct: number; // stock cost as share of net sales (used when the till has no item costs)
  targetLabourPct: number; // wages incl. on-costs as share of net sales
  targetSplh: number; // net sales (£) per staff hour
  minStaff: number; // fewest people on shift while open
  deliveryCommission: number; // Deliveroo / Uber Eats commission on order value
  rentMaxPct: number; // rent & rates ceiling as share of sales
  energyMaxPct: number;
  softwareMaxPct: number;
  wasteMaxPct: number;
}

export type BenchmarkKey = keyof Benchmarks;

export const BUSINESS_LABELS: Record<BusinessType, string> = {
  cafe: "Café / coffee shop",
  restaurant: "Restaurant",
  bar: "Bar / pub",
  takeaway: "Takeaway / delivery kitchen",
};

export const DEFAULTS: Record<BusinessType, Benchmarks> = {
  cafe: { cogsPct: 0.3, targetLabourPct: 0.3, targetSplh: 45, minStaff: 2, deliveryCommission: 0.3, rentMaxPct: 0.12, energyMaxPct: 0.08, softwareMaxPct: 0.02, wasteMaxPct: 0.01 },
  restaurant: { cogsPct: 0.3, targetLabourPct: 0.32, targetSplh: 50, minStaff: 3, deliveryCommission: 0.3, rentMaxPct: 0.12, energyMaxPct: 0.08, softwareMaxPct: 0.02, wasteMaxPct: 0.01 },
  bar: { cogsPct: 0.3, targetLabourPct: 0.28, targetSplh: 60, minStaff: 2, deliveryCommission: 0.3, rentMaxPct: 0.12, energyMaxPct: 0.08, softwareMaxPct: 0.02, wasteMaxPct: 0.01 },
  takeaway: { cogsPct: 0.32, targetLabourPct: 0.25, targetSplh: 55, minStaff: 2, deliveryCommission: 0.3, rentMaxPct: 0.12, energyMaxPct: 0.08, softwareMaxPct: 0.02, wasteMaxPct: 0.01 },
};

export type Evidence = "sourced" | "mixed" | "assumption";

export interface BenchmarkDef {
  key: BenchmarkKey;
  label: string;
  unit: "pct" | "gbp" | "people";
  min: number;
  max: number;
  /** What the published sources say, in one line. */
  publishedRange: string;
  explanation: string;
  evidence: Evidence;
  sources: { label: string; url: string }[];
}

export const BENCHMARK_DEFS: BenchmarkDef[] = [
  {
    key: "targetLabourPct",
    label: "Wages target (% of sales)",
    unit: "pct",
    min: 0.05,
    max: 0.7,
    publishedRange: "25–35% of sales; most operators aim for 25–30%, full-service 30–35%",
    explanation: "Above this, the wage alerts and the overall labour check switch on. Defaults sit inside the published range: higher for table service, lower for counter and takeaway. The split by venue type is our judgement.",
    evidence: "mixed",
    sources: [
      { label: "Shiftbase – cutting labour costs in UK restaurants", url: "https://shiftbase.com/blog/how-to-cut-labour-costs-in-restaurants-uk" },
      { label: "Toast UK – restaurant prime cost", url: "https://pos.toasttab.com/uk/blog/on-the-line/restaurant-prime-cost" },
    ],
  },
  {
    key: "cogsPct",
    label: "Stock cost (% of sales)",
    unit: "pct",
    min: 0.05,
    max: 0.7,
    publishedRange: "28–35% food cost is typical; gross profit target 65–70%",
    explanation: "Used only when your till export has no item costs. Measure it on sales excluding VAT — on VAT-inclusive prices it looks 5–6 points better than it is.",
    evidence: "sourced",
    sources: [
      { label: "NetSuite UK – restaurant food costs", url: "https://www.netsuite.co.uk/portal/uk/resource/articles/accounting/restaurant-food-costs.shtml" },
      { label: "Menzies – hospitality margins", url: "https://www.menzies.co.uk/?p=17669" },
      { label: "Kitchen NMBRS – UK food cost and VAT", url: "https://kitchennmbrs.app/en/blog/uk-restaurant-food-cost-2026-vat" },
    ],
  },
  {
    key: "targetSplh",
    label: "Sales per staff hour (£)",
    unit: "gbp",
    min: 10,
    max: 200,
    publishedRange: "£30–£60 is a common UK baseline; sector range ~£42–£111",
    explanation: "Drives the overstaffing check: an hour needs one person per £X of sales (never fewer than the minimum crew). Varies a lot with price point and service style — set it from your best-run weeks.",
    evidence: "mixed",
    sources: [
      { label: "Bizimply – what to track instead of labour %", url: "https://www.bizimply.com/blog/labour-cost-percentage/" },
      { label: "Harri x Peach report", url: "https://go.harri.com/harri-peach-report" },
    ],
  },
  {
    key: "minStaff",
    label: "Minimum crew while open",
    unit: "people",
    min: 1,
    max: 20,
    publishedRange: "No published benchmark",
    explanation: "Safety and service floor: the app never recommends fewer people than this. Only you know your layout, kitchen and licensing needs.",
    evidence: "assumption",
    sources: [],
  },
  {
    key: "deliveryCommission",
    label: "Delivery-app commission",
    unit: "pct",
    min: 0,
    max: 0.5,
    publishedRange: "Deliveroo / Uber Eats ~20–35%; Just Eat ~14% when you deliver yourself",
    explanation: "Applied to every order whose channel is a delivery app. Use the rate in your partner contract, or import your payout report for exact figures.",
    evidence: "mixed",
    sources: [
      { label: "Which? – the hidden costs of food delivery", url: "https://www.which.co.uk/news/article/the-hidden-costs-of-the-food-delivery-revolution-the-surprising-premium-added-to-your-next-takeaway-a9kAZ8K7lB30" },
      { label: "Dineopen – commission comparison 2026", url: "https://www.dineopen.com/blog/deliveroo-vs-just-eat-vs-uber-eats-commission-2026" },
    ],
  },
  {
    key: "rentMaxPct",
    label: "Rent & rates ceiling (% of sales)",
    unit: "pct",
    min: 0.01,
    max: 0.4,
    publishedRange: "Average leasehold rent ~10% of turnover; ~12% often cited as the most a venue can afford",
    explanation: "Rent above this is flagged as an overhead problem.",
    evidence: "sourced",
    sources: [
      { label: "UKHospitality / Christie & Co benchmarking report", url: "https://channel.stonegatepubpartners.co.uk/Documents/ukhospitality-benchmarking-report.pdf" },
      { label: "Nory – rising rents in UK hospitality", url: "https://www.nory.ai/blog/rising-rental-costs-hospitality-uk-2026" },
    ],
  },
  {
    key: "energyMaxPct",
    label: "Energy ceiling (% of sales)",
    unit: "pct",
    min: 0.01,
    max: 0.3,
    publishedRange: "Reported anywhere from ~3% (pre-2020) to ~11% of turnover now",
    explanation: "Figures vary widely by year and source, so this default is a middle value. Compare with your own last 12 months.",
    evidence: "mixed",
    sources: [
      { label: "IBTimes – energy bills and restaurants", url: "https://www.ibtimes.co.uk/footfall-takes-dive-restaurants-say-energy-bills-will-crush-them-1714783" },
      { label: "UKHospitality – energy costs", url: "https://www.ukhospitality.org.uk/?p=9989" },
    ],
  },
  {
    key: "softwareMaxPct",
    label: "Software ceiling (% of sales)",
    unit: "pct",
    min: 0.001,
    max: 0.1,
    publishedRange: "No published benchmark",
    explanation: "Our assumption: flags subscription creep (duplicate tools, unused seats).",
    evidence: "assumption",
    sources: [],
  },
  {
    key: "wasteMaxPct",
    label: "Waste collection ceiling (% of sales)",
    unit: "pct",
    min: 0.001,
    max: 0.1,
    publishedRange: "No published benchmark",
    explanation: "Our assumption: prompts a quote comparison if collection costs look high.",
    evidence: "assumption",
    sources: [],
  },
];

/** Defaults for the venue type, with the owner's overrides on top. */
export function resolveBenchmarks(type: BusinessType, overrides?: Partial<Benchmarks>): Benchmarks {
  return { ...DEFAULTS[type], ...(overrides ?? {}) };
}
