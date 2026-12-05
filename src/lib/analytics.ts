import type { EntityId, PurchaseRecord, RecordsByEntity, SaleRecord, ShiftRecord } from "./canonical";
import { BUSINESS_LABELS, resolveBenchmarks, type Benchmarks, type BenchmarkKey, type BusinessType } from "./benchmarks";

/**
 * Analytics read only canonical records. Each detector declares the entities
 * it needs, so missing data locks a detector instead of breaking it.
 */

export interface Profile extends Benchmarks {
  label: string;
  type: BusinessType;
}
export const DELIVERY_RE = /deliveroo|uber\s*eats|just\s*eat|delivery|foodhub|menulog/i;
const DRINK_RE = /drink|beverage|coffee|tea|beer|wine|spirit|cocktail|soft|juice|lager|ale|cider|bar\b|hot drinks|cold drinks/i;

/** Overhead categories checked against the owner's ceilings (see benchmarks.ts for sources). */
const OVERHEAD_CHECKS: { match: RegExp; key: BenchmarkKey; action: string }[] = [
  { match: /\brent\b|business rates/i, key: "rentMaxPct", action: "Rent this high is hard to trade through. Raise it at the next rent review, or grow sales in quiet hours." },
  { match: /energy|electric|\bgas\b|utilit/i, key: "energyMaxPct", action: "Compare business energy tariffs and check equipment left on outside trading hours." },
  { match: /software|subscription|saas/i, key: "softwareMaxPct", action: "List every subscription; cancel duplicates and unused seats." },
  { match: /waste|\bbins?\b/i, key: "wasteMaxPct", action: "Get quotes from other waste carriers and check collection frequency." },
];

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH = 365 / 12;
const perMonth = (amount: number, days: number) => (days > 0 ? (amount / days) * MONTH : 0);

export interface Cell {
  day: number;
  hour: number;
  sales: number; // averages per week
  cogs: number;
  labour: number;
  staff: number; // average people on shift in that hour
  overhead: number;
  contribution: number; // sales - cogs - labour
  profit: number; // contribution - overhead share
  weeksActive: number;
}

export interface Leak {
  id: string;
  title: string;
  detail: string;
  action: string;
  monthly: number; // £ per month at stake
  severity: "high" | "medium" | "low";
  needs: EntityId[];
  /** Summary leaks overlap with detailed ones and are excluded from the total. */
  summary?: boolean;
}

export interface Campaign {
  campaign: string;
  channel: string;
  spend: number;
  promoCode: string | null;
  redemptions: number;
  attributedSales: number;
  grossProfit: number;
  roas: number | null;
  costPerRedemption: number | null;
  netReturn: number | null;
  verdict: "profitable" | "loss" | "unmeasured";
  window: string;
}

export interface Detector {
  id: string;
  name: string;
  needs: EntityId[];
  unlocked: boolean;
}

export interface Insights {
  hasData: boolean;
  period: { from: string; to: string; days: number; weeks: number };
  profile: Profile;
  cogsEstimated: boolean;
  cogsSource: "items" | "purchases" | "estimate";
  cogsRate: number;
  stock: ReturnType<typeof stockAnalysis>;
  kpis: {
    netSales: number;
    cogs: number;
    labour: number;
    labourPct: number | null;
    overheads: number;
    marketing: number;
    profit: number;
    marginPct: number | null;
    transactions: number;
    avgWeeklySales: number;
    discounts: number;
    refunds: number;
    deliveryCommission: number;
  };
  delivery: {
    sales: number;
    share: number | null;
    orders: number;
    commission: number;
    gpPctAfterCommission: number | null;
    gpPctInHouse: number | null;
    platforms: { name: string; sales: number; orders: number; commission: number }[];
  };
  menu: {
    mix: { food: number; drink: number; other: number };
    items: { item: string; category: string | null; quantity: number; sales: number; gp: number | null; gpPct: number | null; share: number }[];
    hasCosts: boolean;
  };
  monthly: { netSales: number; profit: number; overheads: number; marketing: number };
  heatmaps: { site: string | null; cells: Cell[]; overheadPerHour: number }[];
  hours: number[];
  locations: { name: string; sales: number; cogs: number; labour: number; labourPct: number | null; overheads: number; profit: number }[];
  overheads: {
    items: { category: string; supplier: string | null; frequency: string; monthly: number; pctSales: number | null; location: string | null; flag: string | null }[];
    totalMonthly: number;
    pctSales: number | null;
    contributionMarginPct: number | null;
    breakEvenMonthlySales: number | null;
  };
  marketing: {
    campaigns: Campaign[];
    channels: { channel: string; spend: number; attributedSales: number; netReturn: number | null }[];
    totalSpend: number;
    measuredSpend: number;
    unmeasuredSpend: number;
    untrackedCodes: { code: string; uses: number; discount: number; sales: number }[];
  };
  leaks: Leak[];
  totalLeakMonthly: number;
  detectors: Detector[];
}

/* ---------------- helpers ---------------- */

/** Commission + fees ÷ order value across delivery-app statements, when there are enough of them. */
export function deliveryTakeRate(data: RecordsByEntity): number | null {
  const rows = data.payout.filter((p) => p.kind === "delivery" && p.gross && p.gross > 0);
  const gross = rows.reduce((a, p) => a + (p.gross ?? 0), 0);
  if (rows.length < 3 || gross < 200) return null;
  return rows.reduce((a, p) => a + p.fees, 0) / gross;
}

const dateOf = (dt: string) => dt.slice(0, 10);
const hourOf = (dt: string) => Number(dt.slice(11, 13));
function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Mon = 0
}
function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function daysBetween(a: string, b: string) {
  const t = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
  return Math.round((t(b) - t(a)) / 86400000);
}
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtHour = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** Splits a shift into (date, hour) slices with the minutes worked in each. */
function* shiftSlices(s: ShiftRecord): Generator<{ date: string; hour: number; minutes: number }> {
  let cur = s.start;
  let guard = 0;
  while (cur < s.end && guard++ < 48) {
    const date = dateOf(cur);
    const hour = hourOf(cur);
    const mins = Number(cur.slice(14, 16));
    const nextHour = hour === 23 ? `${addDays(date, 1)}T00:00` : `${date}T${String(hour + 1).padStart(2, "0")}:00`;
    const sliceEnd = nextHour < s.end ? nextHour : s.end;
    const endMins = sliceEnd === nextHour ? 60 : Number(sliceEnd.slice(14, 16));
    yield { date, hour, minutes: endMins - mins };
    cur = sliceEnd;
  }
}

/* ---------------- main ---------------- */

export function computeInsights(data: RecordsByEntity, businessType: BusinessType, overrides?: Partial<Benchmarks>): Insights {
  const profile: Profile = { ...resolveBenchmarks(businessType, overrides), label: BUSINESS_LABELS[businessType], type: businessType };
  const { cost: costs, marketing, purchase: purchases } = data;
  // Delivery-app statements give the real take-rate; otherwise use the benchmark.
  const measuredTake = deliveryTakeRate(data);
  const DELIVERY_COMMISSION = measuredTake ?? profile.deliveryCommission;
  // A planned rota and worked timesheets for the same day would double-count wages: worked hours win.
  const workedDays = new Set(data.shift.filter((x) => !x.planned).map((x) => `${dateOf(x.start)}|${x.location ?? ""}`));
  const allShifts = data.shift.filter((x) => !x.planned || !workedDays.has(`${dateOf(x.start)}|${x.location ?? ""}`));

  // Analysis window: the most recent 13 weeks, and only where wages are known if a rota was imported
  // (two years of till data next to eight weeks of rota would make wages look tiny).
  const allDates = [...data.sale.map((s) => dateOf(s.occurredAt)), ...allShifts.map((s) => dateOf(s.start))].sort();
  const windowEnd = allDates[allDates.length - 1] ?? "";
  let windowStart = allDates[0] ?? "";
  if (allShifts.length && data.sale.length) {
    const firstShift = allShifts.reduce((m, x) => (dateOf(x.start) < m ? dateOf(x.start) : m), "9999");
    if (firstShift > windowStart) windowStart = firstShift;
  }
  if (windowEnd && daysBetween(windowStart, windowEnd) > 90) windowStart = addDays(windowEnd, -90);
  const inWindow = (d: string) => d >= windowStart && d <= windowEnd;
  const sales = data.sale.filter((x) => inWindow(dateOf(x.occurredAt)));
  const shifts = allShifts.filter((x) => inWindow(dateOf(x.start)));
  const has = Object.fromEntries((Object.keys(data) as EntityId[]).map((e) => [e, data[e].length > 0])) as Record<EntityId, boolean>;
  has.sale = sales.length > 0;
  has.shift = shifts.length > 0;

  // Period = span of sales and shifts.
  const dates = [...sales.map((s) => dateOf(s.occurredAt)), ...shifts.map((s) => dateOf(s.start))].sort();
  const from = dates[0] ?? new Date().toISOString().slice(0, 10);
  const to = dates[dates.length - 1] ?? from;
  const days = dates.length ? daysBetween(from, to) + 1 : 0;
  const occurrences = Array(7).fill(0);
  for (let i = 0; i < days; i++) occurrences[weekday(addDays(from, i))]++;

  // Stock cost: item costs on the till lines if present, else purchases ÷ sales over the
  // weeks the purchase records cover, else the benchmark estimate.
  const withCost = sales.filter((s) => s.cost !== null).length;
  const itemsCosted = sales.length > 0 && withCost / sales.length >= 0.5;
  const bought = purchases.filter((p) => p.kind === "purchase");
  let cogsSource: "items" | "purchases" | "estimate" = itemsCosted ? "items" : "estimate";
  let cogsRate = profile.cogsPct;
  if (!itemsCosted && bought.length) {
    const pd = bought.map((p) => p.date).sort();
    const salesInP = sum(data.sale.filter((x) => dateOf(x.occurredAt) >= pd[0] && dateOf(x.occurredAt) <= pd[pd.length - 1]), (x) => x.net);
    if (salesInP > 0 && daysBetween(pd[0], pd[pd.length - 1]) >= 13) {
      cogsRate = sum(bought, (p) => p.amount) / salesInP;
      cogsSource = "purchases";
    }
  }
  const cogsEstimated = cogsSource === "estimate";
  const cogsOf = (s: SaleRecord) => (itemsCosted && s.cost !== null ? s.cost : s.net * cogsRate);

  const netSales = sum(sales, (s) => s.net);
  const cogs = sum(sales, cogsOf);
  const labour = sum(shifts, (s) => s.cost);
  // Costs written as a share of sales ("card fees 1.75%") follow sales.
  const overheadMonthly = sum(costs, (c) => c.monthly) + sum(costs, (c) => c.pctOfSales ?? 0) * (days ? (netSales / days) * MONTH : 0);
  const overheads = (overheadMonthly / MONTH) * days;
  const marketingInPeriod = marketing.filter((m) => !m.endDate || !m.startDate || (m.endDate >= from && m.startDate <= to));
  const marketingSpend = sum(marketingInPeriod, (m) => m.spend);
  const discounts = sum(sales, (s) => s.discount);
  const refunds = sum(sales, (s) => s.refund);
  const grossSales = sum(sales, (s) => s.gross ?? s.net + s.discount);
  const deliveryShareEst = sum(sales.filter((x) => !!x.channel && DELIVERY_RE.test(x.channel)), (x) => x.net) * DELIVERY_COMMISSION;
  const profit = netSales - cogs - labour - overheads - marketingSpend - refunds - deliveryShareEst;
  const transactions = sales.some((s) => s.orders !== null && s.orders !== undefined) ? sum(sales, (s) => s.orders ?? 0) : new Set(sales.map((s, i) => s.receiptId ?? `row${i}`)).size;

  /* ---- heatmaps: weekday × hour, averaged per week, one per site ---- */
  const key = (d: number, h: number) => d * 24 + h;
  const weeks = days / 7;
  const siteNames = [...new Set([...sales.map((s) => s.location), ...shifts.map((s) => s.location)].filter(Boolean) as string[])];
  const scopes: { site: string | null; sales: SaleRecord[]; shifts: ShiftRecord[]; overheads: number }[] =
    siteNames.length > 1
      ? siteNames.map((site) => {
          const ss = sales.filter((x) => x.location === site);
          const own = sum(costs.filter((c) => c.location === site), (c) => c.monthly);
          const shared = sum(costs.filter((c) => !c.location), (c) => c.monthly) * (netSales ? sum(ss, (x) => x.net) / netSales : 1 / siteNames.length);
          return { site, sales: ss, shifts: shifts.filter((x) => x.location === site), overheads: ((own + shared) / MONTH) * days };
        })
      : [{ site: siteNames[0] ?? null, sales, shifts, overheads }];
  const heatmaps = scopes.map((sc) => ({ site: sc.site, ...buildCells(sc.sales, sc.shifts, sc.overheads, occurrences, cogsOf) }));
  const allCells = heatmaps.flatMap((h) => h.cells);
  const hours = allCells.length ? range(Math.min(...allCells.map((c) => c.hour)), Math.max(...allCells.map((c) => c.hour))) : [];

  /* ---- locations ---- */
  const locNames = [...new Set([...sales.map((s) => s.location), ...shifts.map((s) => s.location)].filter(Boolean) as string[])];
  const sharedOverhead = sum(costs.filter((c) => !c.location), (c) => c.monthly);
  const locations = locNames.map((name) => {
    const ls = sales.filter((s) => s.location === name);
    const lSales = sum(ls, (s) => s.net);
    const lCogs = sum(ls, cogsOf);
    const lLab = sum(shifts.filter((s) => s.location === name), (s) => s.cost);
    const own = sum(costs.filter((c) => c.location === name), (c) => c.monthly);
    const lOh = ((own + (netSales ? sharedOverhead * (lSales / netSales) : sharedOverhead / locNames.length)) / MONTH) * days;
    return { name, sales: r2(lSales), cogs: r2(lCogs), labour: r2(lLab), labourPct: lSales ? lLab / lSales : null, overheads: r2(lOh), profit: r2(lSales - lCogs - lLab - lOh) };
  });

  /* ---- overheads ---- */
  const monthlySales = perMonth(netSales, days);
  const siteMonthlySales = (loc: string | null) => {
    if (!loc) return monthlySales;
    const v = perMonth(sum(sales.filter((x) => x.location === loc), (x) => x.net), days);
    return v > 0 ? v : monthlySales;
  };
  const ohItems = costs
    .map((c) => {
      const base = siteMonthlySales(c.location);
      const monthly = c.monthly + (c.pctOfSales ?? 0) * base;
      const pct = base ? monthly / base : null;
      const check = OVERHEAD_CHECKS.find((b) => b.match.test(c.category));
      const max = check ? profile[check.key] : null;
      return {
        category: c.category,
        supplier: c.supplier,
        frequency: c.pctOfSales ? `${(c.pctOfSales * 100).toFixed(2)}% of sales` : c.frequency,
        monthly: r2(monthly),
        pctSales: pct,
        location: c.location,
        flag: max !== null && pct !== null && pct > max ? `Above your ${(max * 100).toFixed(max < 0.02 ? 1 : 0)}% ceiling${c.location ? ` for ${c.location}` : ""}` : null,
      };
    })
    .sort((a, b) => b.monthly - a.monthly);
  const contributionMarginPct = netSales ? (netSales - cogs - labour) / netSales : null;
  const fixedMonthly = overheadMonthly + perMonth(marketingSpend, days);
  const breakEvenMonthlySales = contributionMarginPct && contributionMarginPct > 0 && has.cost ? fixedMonthly / contributionMarginPct : null;

  /* ---- delivery apps ---- */
  const isDelivery = (x: SaleRecord) => !!x.channel && DELIVERY_RE.test(x.channel);
  const del = sales.filter(isDelivery);
  const delSales = sum(del, (x) => x.net);
  const deliveryCommission = delSales * DELIVERY_COMMISSION;
  const inHouse = sales.filter((x) => !isDelivery(x));
  const inSales = sum(inHouse, (x) => x.net);
  const orderCount = (xs: SaleRecord[]) => (xs.some((x) => x.orders != null) ? sum(xs, (x) => x.orders ?? 0) : new Set(xs.map((x, i) => x.receiptId ?? `r${i}`)).size);
  const platMap = new Map<string, SaleRecord[]>();
  for (const x of del) platMap.set(x.channel!, [...(platMap.get(x.channel!) ?? []), x]);
  const delivery = {
    sales: r2(delSales),
    share: netSales ? delSales / netSales : null,
    orders: orderCount(del),
    commission: r2(deliveryCommission),
    gpPctAfterCommission: delSales ? (delSales - sum(del, cogsOf) - deliveryCommission) / delSales : null,
    gpPctInHouse: inSales ? (inSales - sum(inHouse, cogsOf)) / inSales : null,
    platforms: [...platMap.entries()].map(([name, xs]) => ({ name, sales: r2(sum(xs, (x) => x.net)), orders: orderCount(xs), commission: r2(sum(xs, (x) => x.net) * DELIVERY_COMMISSION) })).sort((a, b) => b.sales - a.sales),
  };

  /* ---- menu: food vs drink mix and item performance ---- */
  const mix = { food: 0, drink: 0, other: 0 };
  const itemMap = new Map<string, { item: string; category: string | null; quantity: number; sales: number; cost: number; costed: boolean }>();
  for (const x of sales) {
    const label = `${x.category ?? ""} ${x.item ?? ""}`;
    if (!x.item && !x.category) mix.other += x.net;
    else if (DRINK_RE.test(label)) mix.drink += x.net;
    else mix.food += x.net;
    if (!x.item) continue;
    const it = itemMap.get(x.item) ?? { item: x.item, category: x.category, quantity: 0, sales: 0, cost: 0, costed: true };
    it.quantity += x.quantity ?? 1;
    it.sales += x.net;
    if (x.cost === null) it.costed = false;
    else it.cost += x.cost;
    itemMap.set(x.item, it);
  }
  const menu = {
    mix: { food: r2(mix.food), drink: r2(mix.drink), other: r2(mix.other) },
    hasCosts: itemsCosted,
    items: [...itemMap.values()]
      .map((it) => ({
        item: it.item,
        category: it.category,
        quantity: it.quantity,
        sales: r2(it.sales),
        gp: itemsCosted && it.costed ? r2(it.sales - it.cost) : null,
        gpPct: itemsCosted && it.costed && it.sales ? (it.sales - it.cost) / it.sales : null,
        share: netSales ? it.sales / netSales : 0,
      }))
      .sort((a, b) => b.sales - a.sales),
  };

  /* ---- stock: purchases, waste and supplier prices ---- */
  const stock = stockAnalysis(purchases, monthlySales);

  /* ---- marketing attribution (promo codes) ---- */
  const salesByCode = new Map<string, SaleRecord[]>();
  for (const s of sales) if (s.promoCode) salesByCode.set(s.promoCode, [...(salesByCode.get(s.promoCode) ?? []), s]);
  const campaignCodes = new Set(marketing.map((m) => m.promoCode).filter(Boolean) as string[]);
  const campaigns: Campaign[] = marketing.map((m) => {
    if (!m.promoCode) {
      return { campaign: m.campaign, channel: m.channel, spend: m.spend, promoCode: null, redemptions: 0, attributedSales: 0, grossProfit: 0, roas: null, costPerRedemption: null, netReturn: null, verdict: "unmeasured", window: windowLabel(m.startDate, m.endDate) };
    }
    const end = m.endDate ? addDays(m.endDate, 7) : null; // 7-day tail after a campaign ends
    const matched = (salesByCode.get(m.promoCode) ?? []).filter((s) => {
      const d = dateOf(s.occurredAt);
      return (!m.startDate || d >= m.startDate) && (!end || d <= end);
    });
    const receipts = new Set(matched.map((s, i) => s.receiptId ?? `r${i}`));
    const attributed = sum(matched, (s) => s.net);
    const gp = attributed - sum(matched, cogsOf);
    return {
      campaign: m.campaign,
      channel: m.channel,
      spend: m.spend,
      promoCode: m.promoCode,
      redemptions: receipts.size,
      attributedSales: r2(attributed),
      grossProfit: r2(gp),
      roas: m.spend ? attributed / m.spend : null,
      costPerRedemption: receipts.size ? m.spend / receipts.size : null,
      netReturn: r2(gp - m.spend),
      verdict: gp >= m.spend ? "profitable" : "loss",
      window: windowLabel(m.startDate, m.endDate),
    };
  });
  const channelMap = new Map<string, { channel: string; spend: number; attributedSales: number; netReturn: number | null }>();
  for (const c of campaigns) {
    const ch = channelMap.get(c.channel) ?? { channel: c.channel, spend: 0, attributedSales: 0, netReturn: null };
    ch.spend += c.spend;
    ch.attributedSales += c.attributedSales;
    if (c.netReturn !== null) ch.netReturn = (ch.netReturn ?? 0) + c.netReturn;
    channelMap.set(c.channel, ch);
  }
  const untrackedCodes = [...salesByCode.entries()]
    .filter(([code]) => !campaignCodes.has(code))
    .map(([code, list]) => ({ code, uses: new Set(list.map((s, i) => s.receiptId ?? `r${i}`)).size, discount: r2(sum(list, (s) => s.discount)), sales: r2(sum(list, (s) => s.net)) }))
    .sort((a, b) => b.discount - a.discount);
  const unmeasuredSpend = sum(campaigns.filter((c) => c.verdict === "unmeasured"), (c) => c.spend);

  /* ---- money leaks ---- */
  const leaks: Leak[] = [];
  const toMonth = (weekly: number) => (weekly * 52) / 12;

  if (has.sale && has.shift) {
    for (const hm of heatmaps) {
      const where = hm.site ? `${hm.site}: ` : "";
      // 1. Trading hours that lose money even before overheads (wages + stock > sales).
      //    Hours with staff but no sales are set-up / close-down and are not flagged.
      const losing = hm.cells.filter((c) => c.labour > 0 && c.sales > 0 && c.contribution < 0 && c.weeksActive >= Math.max(2, weeks / 2));
      const windows = blocks(losing)
        .map((block) => ({ block, weekly: -sum(block, (c) => c.contribution), sales: sum(block, (c) => c.sales), labour: sum(block, (c) => c.labour) }))
        .filter((w) => w.weekly >= 20)
        .sort((x, y) => y.weekly - x.weekly);
      if (windows.length) {
        const weekly = sum(windows, (w) => w.weekly);
        const label = (w: (typeof windows)[number]) => `${DAYS[w.block[0].day]} ${fmtHour(w.block[0].hour)}–${fmtHour(w.block[w.block.length - 1].hour + 1)}`;
        const mostlyIdle = windows.every((w) => w.sales < w.labour * 0.5);
        leaks.push({
          id: `losing-${hm.site ?? "all"}`,
          title: `${where}${windows.length} trading window${windows.length > 1 ? "s" : ""} lose money every week`,
          detail: `Sales don't cover wages plus stock in: ${windows.slice(0, 5).map((w) => `${label(w)} (−£${w.weekly.toFixed(0)}/wk on £${w.sales.toFixed(0)} sales)`).join(", ")}${windows.length > 5 ? ` and ${windows.length - 5} more` : ""}. That's before rent.`,
          action: mostlyIdle
            ? "Cut these windows to the minimum crew or close earlier; if you stay open, run an offer aimed at that slot."
            : "Send one person home earlier or stagger the afternoon shifts so the crew shrinks as trade drops.",
          monthly: r2(toMonth(weekly)),
          severity: weekly > 100 ? "high" : "medium",
          needs: ["sale", "shift"],
        });
      }
      // 2. Overstaffed hours (still covering costs, but more people than the sales need).
      const losingKeys = new Set(losing.map((c) => key(c.day, c.hour)));
      const over = hm.cells
        .filter((c) => !losingKeys.has(key(c.day, c.hour)) && c.staff > 0 && c.sales > 0)
        .map((c) => {
          const needed = Math.max(profile.minStaff, Math.ceil(c.sales / profile.targetSplh));
          const excess = c.staff - needed;
          return { c, needed, excess, weekly: excess * (c.labour / c.staff) };
        })
        .filter((x) => x.excess >= 0.75 && x.weekly > 5);
      if (over.length) {
        const weekly = sum(over, (x) => x.weekly);
        const top = [...over].sort((a, b) => b.weekly - a.weekly).slice(0, 4);
        leaks.push({
          id: `overstaffing-${hm.site ?? "all"}`,
          title: `${where}more staff than trade needs in ${over.length} hour slot${over.length > 1 ? "s" : ""} a week`,
          detail: `Rule of thumb: one person per £${profile.targetSplh} of sales an hour, minimum ${profile.minStaff}. Biggest gaps: ${top.map((x) => `${DAYS[x.c.day]} ${fmtHour(x.c.hour)} (${x.c.staff.toFixed(1)} on, ${x.needed} needed)`).join(", ")}.`,
          action: "Shorten or stagger these shifts on next week's rota.",
          monthly: r2(toMonth(weekly)),
          severity: toMonth(weekly) > 400 ? "high" : "medium",
          needs: ["sale", "shift"],
        });
      }
    }
    // Summary: overall labour %
    const labourPct = netSales ? labour / netSales : 0;
    if (labourPct > profile.targetLabourPct + 0.03) {
      leaks.push({
        id: "labour-pct",
        title: `Wages are ${(labourPct * 100).toFixed(0)}% of sales (target ${(profile.targetLabourPct * 100).toFixed(0)}%)`,
        detail: "Overall picture — the hour-by-hour items show where the extra wages go.",
        action: "Fix the specific hours above first; re-check after two weeks.",
        monthly: r2(perMonth((labourPct - profile.targetLabourPct) * netSales, days)),
        severity: "medium",
        needs: ["sale", "shift"],
        summary: true,
      });
    }
  }

  if (has.sale) {
    const untrackedDiscount = sum(untrackedCodes, (c) => c.discount) + sum(sales.filter((s) => !s.promoCode), (s) => s.discount);
    const discPct = grossSales ? discounts / grossSales : 0;
    if (untrackedDiscount > 0 && (discPct > 0.03 || perMonth(untrackedDiscount, days) > 150)) {
      leaks.push({
        id: "discounts",
        title: `£${Math.round(perMonth(untrackedDiscount, days)).toLocaleString("en-GB")}/month in discounts not linked to any campaign`,
        detail: `Discounts are ${(discPct * 100).toFixed(1)}% of gross sales.${untrackedCodes.length ? ` Codes with no campaign: ${untrackedCodes.slice(0, 3).map((c) => `${c.code} (${c.uses} uses)`).join(", ")}.` : ""}`,
        action: "Retire codes that aren't part of a campaign, and require a reason for manual discounts at the till.",
        monthly: r2(perMonth(untrackedDiscount, days)),
        severity: perMonth(untrackedDiscount, days) > 300 ? "high" : "medium",
        needs: ["sale"],
      });
    }
    if (netSales && refunds / netSales > 0.015) {
      leaks.push({
        id: "refunds",
        title: `Refunds are ${((refunds / netSales) * 100).toFixed(1)}% of sales`,
        detail: `£${perMonth(refunds, days).toFixed(0)} a month refunded.`,
        action: "Check which items and staff the refunds come from; above ~1.5% is worth investigating.",
        monthly: r2(perMonth(refunds, days)),
        severity: "medium",
        needs: ["sale"],
      });
    }
    if (!cogsEstimated && netSales && cogs / netSales > profile.cogsPct + 0.05) {
      leaks.push({
        id: "cogs",
        title: `Stock costs are ${((cogs / netSales) * 100).toFixed(0)}% of sales (typical ${(profile.cogsPct * 100).toFixed(0)}%)`,
        detail: "Your item costs are high for this type of business.",
        action: "Re-price the lowest-margin items or renegotiate with suppliers.",
        monthly: r2(perMonth(cogs - netSales * profile.cogsPct, days)),
        severity: "medium",
        needs: ["sale"],
      });
    }
  }

  if (delSales > 0 && delivery.gpPctAfterCommission !== null && delivery.gpPctInHouse !== null && delivery.gpPctAfterCommission < delivery.gpPctInHouse - 0.15) {
    const uplift = 0.15;
    leaks.push({
      id: "delivery",
      title: `Delivery apps keep ~£${Math.round(perMonth(deliveryCommission, days)).toLocaleString("en-GB")}/month in commission`,
      detail: `${((delivery.share ?? 0) * 100).toFixed(0)}% of sales come through delivery apps. After an estimated ${Math.round(DELIVERY_COMMISSION * 100)}% commission and stock, each £10 delivery order keeps £${(delivery.gpPctAfterCommission * 10).toFixed(2)} versus £${(delivery.gpPctInHouse * 10).toFixed(2)} in-house — before wages.`,
      action: `Price delivery menus ~${uplift * 100}% above in-house (common practice), drop low-margin dishes from the app menu, and push regulars to direct ordering.`,
      monthly: r2(perMonth(delSales * uplift * (1 - DELIVERY_COMMISSION), days)),
      severity: delivery.gpPctAfterCommission < 0.3 ? "high" : "medium",
      needs: ["sale"],
    });
  }
  if (menu.hasCosts) {
    const weak = menu.items.filter((i) => i.gpPct !== null && i.gpPct < 1 - profile.cogsPct - 0.15 && i.share > 0.02);
    if (weak.length) {
      const target = 1 - profile.cogsPct;
      leaks.push({
        id: "menu-margin",
        title: `${weak.length} popular dish${weak.length > 1 ? "es" : ""} with thin margins`,
        detail: weak.slice(0, 4).map((i) => `${i.item} ${((i.gpPct ?? 0) * 100).toFixed(0)}% GP`).join(", ") + ` (target ~${(target * 100).toFixed(0)}%).`,
        action: "Re-price, re-portion or re-spec these dishes — they sell well, so small changes add up.",
        monthly: r2(perMonth(sum(weak, (i) => (target - (i.gpPct ?? 0)) * i.sales), days)),
        severity: "medium",
        needs: ["sale"],
      });
    }
  }

  if (stock.waste.monthly > 0) {
    leaks.push({
      id: "waste",
      title: `£${Math.round(stock.waste.monthly).toLocaleString("en-GB")}/month of stock thrown away`,
      detail: `That's ${((stock.waste.pctOfPurchases ?? 0) * 100).toFixed(1)}% of what you buy. Most wasted: ${stock.waste.topItems.slice(0, 3).map((i) => `${i.item} (£${Math.round(i.monthly)}/mo)`).join(", ")}.`,
      action: "Lower the prep / order quantities for these items on quiet days (use the forecast), and order smaller, more often.",
      monthly: r2(stock.waste.monthly),
      severity: (stock.waste.pctOfPurchases ?? 0) > 0.04 ? "medium" : "low",
      needs: ["purchase"],
    });
  }
  if (stock.priceRises.length) {
    const total = sum(stock.priceRises, (p) => p.monthlyImpact);
    leaks.push({
      id: "price-rises",
      title: `Supplier prices up on ${stock.priceRises.length} item${stock.priceRises.length > 1 ? "s" : ""}`,
      detail: stock.priceRises.slice(0, 4).map((p) => `${p.item} from ${p.supplier}: £${p.oldPrice.toFixed(2)} → £${p.newPrice.toFixed(2)}${p.unit ? ` per ${p.unit}` : ""} (+${Math.round(p.changePct * 100)}%)`).join("; ") + ".",
      action: "Ask the supplier to hold the old price, get a quote from another supplier, or re-price the dishes that use it.",
      monthly: r2(total),
      severity: total > 150 ? "medium" : "low",
      needs: ["purchase"],
    });
  }

  if (has.marketing) {
    for (const c of campaigns.filter((x) => x.verdict === "loss")) {
      leaks.push({
        id: `mkt-${c.campaign}`,
        title: `“${c.campaign}” cost more than it brought in`,
        detail: `£${c.spend.toFixed(0)} spent; ${c.redemptions} customers used ${c.promoCode}, bringing £${c.attributedSales.toFixed(0)} sales and £${c.grossProfit.toFixed(0)} gross profit${c.costPerRedemption ? ` (£${c.costPerRedemption.toFixed(2)} per customer)` : ""}.`,
        action: "Stop or redesign this campaign; move the budget to the best-performing channel.",
        monthly: r2(perMonth(-(c.netReturn ?? 0), Math.max(days, 30))),
        severity: -(c.netReturn ?? 0) > 200 ? "high" : "low",
        needs: ["marketing", "sale"],
      });
    }
    if (unmeasuredSpend > 0) {
      leaks.push({
        id: "mkt-unmeasured",
        title: `£${unmeasuredSpend.toFixed(0)} of marketing can't be measured`,
        detail: `${campaigns.filter((c) => c.verdict === "unmeasured").map((c) => c.campaign).join(", ")} ha${campaigns.filter((c) => c.verdict === "unmeasured").length > 1 ? "ve" : "s"} no promo code, so no sale can be linked to it.`,
        action: "Give every campaign its own code or link so you can see whether it pays.",
        monthly: 0,
        severity: "low",
        needs: ["marketing"],
      });
    }
  }

  if (has.cost && has.sale) {
    for (const item of ohItems.filter((i) => i.flag)) {
      const check = OVERHEAD_CHECKS.find((b) => b.match.test(item.category))!;
      const base = siteMonthlySales(item.location);
      leaks.push({
        id: `oh-${item.category}-${item.location ?? "all"}`,
        title: `${item.category}${item.location ? ` (${item.location})` : ""} is ${((item.pctSales ?? 0) * 100).toFixed(1)}% of sales`,
        detail: `£${item.monthly.toFixed(0)}/month${item.supplier ? ` to ${item.supplier}` : ""}. ${item.flag}.`,
        action: check.action,
        monthly: r2(item.monthly - profile[check.key] * base),
        severity: "low",
        needs: ["cost", "sale"],
      });
    }
  }

  leaks.sort((a, b) => Number(!!a.summary) - Number(!!b.summary) || b.monthly - a.monthly);
  const totalLeakMonthly = r2(sum(leaks.filter((l) => !l.summary), (l) => l.monthly));

  const detectors: Detector[] = [
    { id: "profit-hours", name: "Profit by hour & loss-making hours", needs: ["sale", "shift"] as EntityId[] },
    { id: "staffing", name: "Staffing recommendations", needs: ["sale", "shift"] as EntityId[] },
    { id: "discounts", name: "Discounts & refunds", needs: ["sale"] as EntityId[] },
    { id: "overheads", name: "Overheads & break-even", needs: ["cost", "sale"] as EntityId[] },
    { id: "marketing", name: "Marketing return (promo-code attribution)", needs: ["marketing", "sale"] as EntityId[] },
    { id: "delivery", name: "Delivery-app commission (needs a channel column)", needs: ["sale"] as EntityId[] },
    { id: "stock", name: "Stock cost, waste & supplier price rises", needs: ["purchase"] as EntityId[] },
    { id: "cogs", name: "Margin per dish (needs item costs on the till export)", needs: ["sale"] as EntityId[] },
  ].map((d) => ({ ...d, unlocked: d.needs.every((e) => has[e]) && (d.id !== "cogs" || itemsCosted) && (d.id !== "delivery" || sales.some((x) => x.channel)) }));

  return {
    hasData: has.sale || has.shift || has.cost || has.marketing,
    period: { from, to, days, weeks: r2(weeks) },
    profile,
    cogsEstimated,
    cogsSource,
    cogsRate,
    stock,
    kpis: {
      netSales: r2(netSales),
      cogs: r2(cogs),
      labour: r2(labour),
      labourPct: netSales ? labour / netSales : null,
      overheads: r2(overheads),
      marketing: r2(marketingSpend),
      profit: r2(profit),
      marginPct: netSales ? profit / netSales : null,
      transactions,
      avgWeeklySales: weeks ? r2(netSales / weeks) : 0,
      discounts: r2(discounts),
      refunds: r2(refunds),
      deliveryCommission: r2(deliveryCommission),
    },
    delivery,
    menu,
    monthly: { netSales: r2(monthlySales), profit: r2(perMonth(profit, days)), overheads: r2(overheadMonthly), marketing: r2(perMonth(marketingSpend, days)) },
    heatmaps,
    hours,
    locations,
    overheads: {
      items: ohItems,
      totalMonthly: r2(overheadMonthly),
      pctSales: monthlySales ? overheadMonthly / monthlySales : null,
      contributionMarginPct,
      breakEvenMonthlySales: breakEvenMonthlySales ? r2(breakEvenMonthlySales) : null,
    },
    marketing: {
      campaigns,
      channels: [...channelMap.values()].sort((a, b) => b.spend - a.spend),
      totalSpend: r2(sum(campaigns, (c) => c.spend)),
      measuredSpend: r2(sum(campaigns, (c) => c.spend) - unmeasuredSpend),
      unmeasuredSpend: r2(unmeasuredSpend),
      untrackedCodes,
    },
    leaks,
    totalLeakMonthly,
    detectors,
  };
}

function sum<T>(xs: T[], f: (x: T) => number) {
  let t = 0;
  for (const x of xs) t += f(x);
  return t;
}
function range(a: number, b: number) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
/** Groups cells into consecutive-hour blocks on the same weekday. */
function blocks(cells: Cell[]): Cell[][] {
  const sorted = [...cells].sort((a, b) => a.day - b.day || a.hour - b.hour);
  const out: Cell[][] = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    const prev = last?.[last.length - 1];
    if (prev && prev.day === c.day && prev.hour + 1 === c.hour) last.push(c);
    else out.push([c]);
  }
  return out;
}
function windowLabel(a: string | null, b: string | null) {
  if (!a && !b) return "all dates";
  return `${a ?? "…"} → ${b ?? "…"}`;
}

/** Weekday × hour cells for one scope (a site, or the whole business), averaged per week. */
function buildCells(sales: SaleRecord[], shifts: ShiftRecord[], overheads: number, occurrences: number[], cogsOf: (s: SaleRecord) => number) {
  const acc = Array.from({ length: 7 * 24 }, () => ({ sales: 0, cogs: 0, labour: 0, staffHours: 0, active: new Set<string>() }));
  for (const s of sales) {
    const d = dateOf(s.occurredAt);
    const c = acc[weekday(d) * 24 + hourOf(s.occurredAt)];
    c.sales += s.net;
    c.cogs += cogsOf(s);
    c.active.add(d);
  }
  for (const s of shifts) {
    const total = Math.max(1, s.hours * 60);
    const span = daysBetween(dateOf(s.start), dateOf(s.end)) * 1440 + (hourOf(s.end) * 60 + +s.end.slice(14, 16)) - (hourOf(s.start) * 60 + +s.start.slice(14, 16));
    const paidShare = span > 0 ? Math.min(1, total / span) : 1; // unpaid breaks spread evenly
    for (const sl of shiftSlices(s)) {
      const c = acc[weekday(sl.date) * 24 + sl.hour];
      c.labour += s.cost * ((sl.minutes * paidShare) / total);
      c.staffHours += (sl.minutes / 60) * paidShare;
      c.active.add(sl.date);
    }
  }
  const activeHours = acc.reduce((a, c) => a + c.active.size, 0);
  const overheadPerHour = activeHours ? overheads / activeHours : 0;
  const cells: Cell[] = [];
  acc.forEach((c, i) => {
    if (!c.active.size) return;
    const day = Math.floor(i / 24);
    const n = occurrences[day] || 1;
    const sales = c.sales / n;
    const cg = c.cogs / n;
    const lab = c.labour / n;
    const oh = (overheadPerHour * c.active.size) / n;
    cells.push({ day, hour: i % 24, sales: r2(sales), cogs: r2(cg), labour: r2(lab), staff: r2(c.staffHours / n), overhead: r2(oh), contribution: r2(sales - cg - lab), profit: r2(sales - cg - lab - oh), weeksActive: c.active.size });
  });
  return { cells, overheadPerHour: r2(overheadPerHour) };
}

/** Stock bought, waste and supplier unit-price changes from purchase records. */
function stockAnalysis(purchases: PurchaseRecord[], monthlySales: number) {
  const bought = purchases.filter((p) => p.kind === "purchase");
  const waste = purchases.filter((p) => p.kind === "waste");
  const ds = purchases.map((p) => p.date).sort();
  const spanDays = ds.length ? daysBetween(ds[0], ds[ds.length - 1]) + 1 : 0;
  const monthly = (x: number) => (spanDays ? (x / Math.max(spanDays, 7)) * MONTH : 0);
  const group = (xs: PurchaseRecord[], key: (p: PurchaseRecord) => string) => {
    const m = new Map<string, number>();
    for (const p of xs) m.set(key(p), (m.get(key(p)) ?? 0) + p.amount);
    return [...m.entries()].map(([name, v]) => ({ name, monthly: r2(monthly(v)), pctSales: monthlySales ? monthly(v) / monthlySales : null })).sort((a, b) => b.monthly - a.monthly);
  };
  const boughtTotal = sum(bought, (p) => p.amount);
  const wasteTotal = sum(waste, (p) => p.amount);
  const wasteItems = new Map<string, number>();
  for (const w of waste) wasteItems.set(w.item ?? "Unlabelled", (wasteItems.get(w.item ?? "Unlabelled") ?? 0) + w.amount);

  // Unit price: earliest three deliveries vs latest three, per supplier + item.
  const byItem = new Map<string, PurchaseRecord[]>();
  for (const p of bought) if (p.item && p.quantity && p.quantity > 0) byItem.set(`${p.supplier ?? ""}|${p.item}`, [...(byItem.get(`${p.supplier ?? ""}|${p.item}`) ?? []), p]);
  const priceRises = [...byItem.values()]
    .filter((xs) => xs.length >= 6)
    .map((xs) => {
      const sorted = [...xs].sort((a, b) => (a.date < b.date ? -1 : 1));
      const unit = (ys: PurchaseRecord[]) => sum(ys, (p) => p.amount) / sum(ys, (p) => p.quantity!);
      const oldPrice = unit(sorted.slice(0, 3));
      const newPrice = unit(sorted.slice(-3));
      const qtyMonthly = monthly(sum(sorted, (p) => p.quantity!));
      return { supplier: sorted[0].supplier ?? "supplier", item: sorted[0].item!, unit: sorted[0].unit, oldPrice, newPrice, changePct: (newPrice - oldPrice) / oldPrice, monthlyImpact: r2((newPrice - oldPrice) * qtyMonthly) };
    })
    .filter((x) => x.changePct >= 0.05)
    .sort((a, b) => b.monthlyImpact - a.monthlyImpact);

  return {
    hasData: purchases.length > 0,
    from: ds[0] ?? null,
    to: ds[ds.length - 1] ?? null,
    boughtMonthly: r2(monthly(boughtTotal)),
    pctSales: monthlySales ? monthly(boughtTotal) / monthlySales : null,
    byCategory: group(bought, (p) => p.category ?? "Other"),
    bySupplier: group(bought, (p) => p.supplier ?? "Unknown"),
    waste: {
      monthly: r2(monthly(wasteTotal)),
      pctOfPurchases: boughtTotal ? wasteTotal / boughtTotal : null,
      topItems: [...wasteItems.entries()].map(([item, v]) => ({ item, monthly: r2(monthly(v)) })).sort((a, b) => b.monthly - a.monthly),
    },
    priceRises,
  };
}
