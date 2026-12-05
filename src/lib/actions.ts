import type { Insights } from "./analytics";
import type { RecordsByEntity } from "./canonical";
import type { InflationSeries } from "./context";
import { LINE } from "./costModel";
import type { ForecastResult } from "./forecast/engine";
import type { StaffingPlan } from "./forecast/staffing";
import type { Pnl } from "./pnl";

/**
 * The weekly to-do list: every finding from the P&L, the menu, the forecast and public data,
 * turned into one instruction with the money at stake, how sure we are, and how hard it is.
 * Ranked by £ a month; legal risks first.
 */

export type ActionArea = "menu" | "staff" | "costs" | "suppliers" | "marketing" | "hours" | "cash" | "guests" | "pricing" | "legal" | "data";

export interface Action {
  id: string;
  area: ActionArea;
  title: string;
  why: string;
  /** £ a month this is worth if done (0 when it can't be priced, e.g. a missing file). */
  impactMonthly: number;
  confidence: "measured" | "estimated";
  effort: "quick" | "medium" | "project";
  /** Where the evidence is. */
  href: string;
  /** Do it before this date (events, next week's rota). */
  due?: string;
  steps?: string[];
}

export interface ActionState {
  status: "done" | "dismissed";
  at: string;
  /** What the action was worth when it was marked done, to check later whether it worked. */
  impactAtDone?: number;
}

export const AREA_LABELS: Record<ActionArea, string> = {
  legal: "Must fix",
  menu: "Menu",
  pricing: "Prices",
  staff: "Staffing",
  costs: "Bills",
  suppliers: "Suppliers",
  marketing: "Marketing",
  hours: "Opening hours",
  cash: "Cash",
  guests: "Guests",
  data: "Data",
};

const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const LEAK_AREA: Record<string, ActionArea> = {
  "labour-pct": "staff",
  discounts: "pricing",
  refunds: "guests",
  cogs: "menu",
  delivery: "pricing",
  "menu-margin": "menu",
  waste: "suppliers",
  "price-rises": "suppliers",
  "mkt-unmeasured": "marketing",
};

export function buildActions(input: {
  data: RecordsByEntity;
  ins: Insights;
  pnl: Pnl;
  forecast?: ForecastResult | null;
  staffing?: StaffingPlan | null;
  inflation?: InflationSeries[];
  today: string;
}): Action[] {
  const { data, ins, pnl, forecast, staffing, inflation = [], today } = input;
  const out: Action[] = [];
  const sales = pnl.revenue.netSales;

  /* ---- legal first ---- */
  const nlw = pnl.checks.find((c) => /National Living Wage/.test(c));
  if (nlw) out.push({ id: "legal-nlw", area: "legal", title: "Check pay rates below the National Living Wage", why: nlw, impactMonthly: 0, confidence: "measured", effort: "quick", href: "/pnl#people" });

  /* ---- the leaks the insights engine already measured ---- */
  const leaks = ins.leaks.filter((x) => !x.summary && x.monthly > 0);
  const leakIds = new Set(leaks.map((l) => l.id));
  // The same advice for two sites/slots needs the leak title to tell them apart.
  const dupAction = new Set(leaks.map((l) => l.action).filter((a, i, all) => all.indexOf(a) !== i));
  for (const l of leaks) {
    const area: ActionArea = LEAK_AREA[l.id] ?? (/^(hour|slot|loss)/.test(l.id) ? "hours" : l.id.startsWith("oh-") || l.id.startsWith("overhead") ? "costs" : l.id.startsWith("mkt") ? "marketing" : "staff");
    out.push({ id: `leak-${l.id}`, area, title: dupAction.has(l.action) ? `${l.title.charAt(0).toUpperCase()}${l.title.slice(1)}: ${l.action.charAt(0).toLowerCase()}${l.action.slice(1)}` : l.action, why: `${l.title.charAt(0).toUpperCase()}${l.title.slice(1)}. ${l.detail}`, impactMonthly: l.monthly, confidence: ins.cogsEstimated && /cogs|menu/.test(l.id) ? "estimated" : "measured", effort: area === "staff" || area === "hours" ? "quick" : "medium", href: "/insights" });
  }

  /* ---- menu engineering ---- */
  const reprice = pnl.menu.dishes.filter((d) => d.suggestedPrice && (d.quadrant === "plowhorse" || d.quadrant === "star") && (d.upliftMonthly ?? 0) > 5).slice(0, 6);
  if (reprice.length) {
    out.push({
      id: "menu-reprice",
      area: "pricing",
      title: `Reprice ${reprice.length} popular dish${reprice.length > 1 ? "es" : ""} that sell well but earn little`,
      why: `They're below the ${pct(pnl.menu.targetGpPct)} gross-margin target. Rises are capped at 10% so guests barely notice; the figure assumes sales hold.`,
      impactMonthly: reprice.reduce((a, d) => a + (d.upliftMonthly ?? 0), 0) * 0.85,
      confidence: "estimated",
      effort: "quick",
      href: "/menu",
      steps: reprice.map((d) => `${d.item}: £${((d.price ?? 0) * 1.2).toFixed(2)} → £${d.suggestedPrice!.toFixed(2)} (${gbp(d.upliftMonthly ?? 0)}/mo)`),
    });
  }
  const dogs = pnl.menu.dishes.filter((d) => d.quadrant === "dog");
  if (dogs.length >= 2) out.push({ id: "menu-dogs", area: "menu", title: `Cut or rework ${dogs.length} dishes nobody orders that earn little`, why: "They tie up stock, prep time and menu space. Fewer dishes also means less waste and faster service.", impactMonthly: 0, confidence: "measured", effort: "medium", href: "/menu", steps: dogs.slice(0, 6).map((d) => `${d.item} (${Math.round(d.soldMonthly)} a month, ${d.gpPct !== null ? pct(d.gpPct) : "?"} GP)`) });
  const puzzles = pnl.menu.dishes.filter((d) => d.quadrant === "puzzle").slice(0, 4);
  if (puzzles.length) out.push({ id: "menu-puzzles", area: "menu", title: `Push ${puzzles.length} high-margin dish${puzzles.length > 1 ? "es" : ""} guests overlook`, why: "Put them top-right on the menu, give them a better name, and have staff recommend them. Each extra one sold earns more than an average dish.", impactMonthly: puzzles.reduce((a, d) => a + (d.gp ?? 0) * Math.max(4, d.soldMonthly * 0.3), 0), confidence: "estimated", effort: "quick", href: "/menu", steps: puzzles.map((d) => `${d.item}: £${(d.gp ?? 0).toFixed(2)} profit each`) });

  /* ---- bills above rules of thumb ---- */
  const seen = new Set<string>();
  for (const l of pnl.lines) {
    if (!l.flag || seen.has(l.id) || !sales) continue;
    seen.add(l.id);
    const def = LINE[l.id];
    const total = pnl.lines.filter((x) => x.id === l.id).reduce((a, x) => a + x.monthly, 0);
    const over = def?.maxPct ? total - def.maxPct * sales : 0;
    if (over < 20) continue;
    out.push({ id: `bill-${l.id}`, area: l.controllable ? "costs" : "costs", title: def?.tip ?? `Bring ${l.label.toLowerCase()} down`, why: `${l.label} is ${gbp(total)}/month, ${pct(total / sales)} of sales (${l.flag.toLowerCase()}).`, impactMonthly: l.controllable ? over * 0.5 : over * 0.2, confidence: l.basis === "estimated" ? "estimated" : "measured", effort: l.controllable ? "medium" : "project", href: "/pnl" });
  }

  /* ---- hidden costs ---- */
  for (const h of pnl.hidden) {
    if (h.id === "stock-gap") out.push({ id: "hidden-stock-gap", area: "suppliers", title: "Weigh portions and log every bit of waste for two weeks", why: `${gbp(h.monthly)}/month of stock is unaccounted for. ${h.detail}`, impactMonthly: h.monthly * 0.5, confidence: "estimated", effort: "medium", href: "/pnl#hidden", steps: ["Scales on the pass for the five best-sellers", "Waste sheet by the bin, filled every shift", "Lock the dry store and drinks cellar; one key holder per shift", "Re-count stock in two weeks and compare"] });
    if (h.id === "no-shows") out.push({ id: "hidden-no-shows", area: "guests", title: "Take card details for bookings of 6+ and Friday/Saturday nights", why: `No-shows cost about ${gbp(h.monthly)}/month in lost gross profit. Card holds typically cut no-shows by more than half; send a reminder text the day before.`, impactMonthly: h.monthly * 0.5, confidence: "estimated", effort: "quick", href: "/pnl#hidden" });
    if (h.id === "supplier-creep" && !leakIds.has("price-rises")) out.push({ id: "hidden-creep", area: "suppliers", title: "Get two competing quotes for the items whose price went up", why: h.detail, impactMonthly: h.monthly * 0.4, confidence: "estimated", effort: "medium", href: "/insights" });
    if (h.id === "turnover") out.push({ id: "hidden-turnover", area: "staff", title: "Talk to the team about rota stability before more people leave", why: h.detail, impactMonthly: h.monthly * 0.3, confidence: "estimated", effort: "project", href: "/pnl#hidden", steps: ["Publish the rota two weeks ahead", "Give the regulars their preferred shifts first", "Share tronc/service charge transparently"] });
    if (h.id === "stock-cash") out.push({ id: "hidden-stock-cash", area: "cash", title: "Order smaller and more often to free up cash", why: h.detail, impactMonthly: 0, confidence: "measured", effort: "medium", href: "/pnl#hidden" });
  }
  const cashShort = pnl.lines.find((l) => l.label === "Cash shortages");
  if (cashShort && cashShort.monthly > 10) out.push({ id: "cash-short", area: "cash", title: "Count the till at every shift change, one person per drawer", why: `Cash-ups show ${gbp(cashShort.monthly)}/month missing. Named drawers and blind counts make shortfalls traceable.`, impactMonthly: cashShort.monthly * 0.8, confidence: "measured", effort: "quick", href: "/pnl" });

  /* ---- fees ---- */
  const cardFee = pnl.kpis.find((k) => k.id === "card-fee");
  const cardLine = pnl.lines.find((l) => l.id === "fee-card");
  if (cardFee?.value && cardFee.value > 0.012 && cardLine) out.push({ id: "fee-card", area: "costs", title: "Ask two card providers to beat your current rate", why: `You're paying ${pct(cardFee.value)} on card takings. Small venues commonly get 1.0–1.2% blended.`, impactMonthly: cardLine.monthly * (1 - 0.011 / cardFee.value), confidence: "measured", effort: "quick", href: "/pnl" });
  else if (cardLine?.basis === "estimated" && cardLine.monthly > 200 && pnl.coverage.some((c) => c.entity === "payout" && c.have)) out.push({ id: "data-card", area: "data", title: "Upload a card-processor statement", why: `Card fees are estimated at ${gbp(cardLine.monthly)}/month. Your statement gives the real rate so we can tell you if it's worth switching.`, impactMonthly: 0, confidence: "estimated", effort: "quick", href: "/upload" });
  const take = pnl.kpis.find((k) => k.id === "delivery-take");
  if (take?.value && take.value > 0.32 && !leakIds.has("delivery")) out.push({ id: "fee-delivery-take", area: "pricing", title: "Price your delivery menu 15% above eat-in", why: `Delivery apps keep ${pct(take.value)} of each order including refunds and offers. Most operators price delivery menus above in-house to cover it.`, impactMonthly: (pnl.revenue.byChannel.filter((c) => /deliveroo|uber|just|delivery/i.test(c.channel)).reduce((a, c) => a + c.monthly, 0)) * 0.15 * (1 - take.value) * 0.7, confidence: "estimated", effort: "quick", href: "/pnl" });

  /* ---- inflation: menu prices vs what food costs are doing ---- */
  const food = inflation.find((s) => s.id === "d7g8");
  const eatingOut = inflation.find((s) => s.id === "d7ja");
  const drift = priceDrift(data);
  if (food && eatingOut && drift && drift.months >= 3) {
    const yours = drift.change * (12 / drift.months);
    if (eatingOut.latest - yours > 0.015) {
      out.push({
        id: "pricing-inflation",
        area: "pricing",
        title: `Your prices are falling behind: restaurants nationally are up ${pct(eatingOut.latest)} a year`,
        why: `Your average dish price moved ${pct(drift.change)} in ${drift.months} months (about ${pct(yours)} a year). Food prices are up ${pct(food.latest)} (ONS, ${food.month}). A ${pct(Math.min(0.05, eatingOut.latest - yours))} rise on your best-sellers keeps you level with the market.`,
        impactMonthly: sales * Math.min(0.05, eatingOut.latest - yours) * 0.8,
        confidence: "estimated",
        effort: "quick",
        href: "/menu",
      });
    }
  }

  /* ---- the next two weeks ---- */
  if (forecast?.ok) {
    const coming = forecast.days.filter((d) => !d.closed && d.date >= today).slice(0, 14);
    for (const d of coming) {
      const lift = d.usual ? d.p50 / d.usual - 1 : 0;
      const named = [...d.events.filter((e) => !/Payday|University|School/.test(e)), ...d.ownerEvents];
      if (Math.abs(lift) < 0.15 && !named.length) continue;
      if (Math.abs(lift) < 0.08) continue;
      const busy = lift > 0;
      const why = named.length ? named.join(", ") : d.weather ? (d.weather.rainMm >= 5 ? `${Math.round(d.weather.rainMm)}mm of rain forecast` : d.weather.tempMax >= 22 ? `${Math.round(d.weather.tempMax)}°C forecast` : "your recent pattern") : "your recent pattern";
      const plan = staffing?.days.find((s) => s.date === d.date);
      out.push({
        id: `day-${d.date}`,
        area: "hours",
        title: `${busy ? "Gear up for" : "Run lean on"} ${day(d.date)}: about ${gbp(d.p50)} expected (${busy ? "+" : ""}${Math.round(lift * 100)}% vs a usual ${day(d.date).slice(0, 3)})`,
        why: `${why}. Likely range ${gbp(d.p10)}–${gbp(d.p90)}.${plan ? ` Suggested staffing: ${plan.staffHours.toFixed(0)} staff-hours.` : ""}`,
        impactMonthly: Math.abs(d.p50 - d.usual) * 0.05,
        confidence: "estimated",
        effort: "quick",
        href: "/forecast",
        due: d.date,
        steps: busy ? ["Add cover at the peak hours on the rota", "Increase prep and the next order for your best-sellers", "Open more booking slots / a set menu if it's an occasion"] : ["Trim a shift at the quiet end of the day", "Prep and order less of the perishables", "Push a quiet-day offer to regulars"],
      });
    }
  }

  /* ---- missing data that would sharpen everything ---- */
  const missing = pnl.coverage.filter((c) => !c.have);
  const want: [string, string][] = [
    ["recipe", "Upload your recipe or dish-costing sheet"],
    ["stockcount", "Do a stock take at the start and end of the month and upload both"],
    ["payout", "Upload your Deliveroo/Uber Eats and card statements"],
    ["shift", "Upload your rota or timesheets"],
    ["purchase", "Upload supplier invoices or your purchases list"],
    ["booking", "Upload your bookings export"],
    ["ledger", "Upload a bank or Xero/QuickBooks export"],
  ];
  for (const [e, title] of want) {
    const m = missing.find((x) => x.entity === e);
    if (m) out.push({ id: `data-${e}`, area: "data", title, why: `Unlocks: ${m.unlocks}.`, impactMonthly: 0, confidence: "estimated", effort: "quick", href: "/upload" });
  }

  // Rank: legal first, then money (dated items by date among themselves), data last.
  const rank = (a: Action) => (a.area === "legal" ? 0 : a.area === "data" ? 2 : 1);
  return out
    .map((a) => ({ ...a, impactMonthly: Math.round(a.impactMonthly) }))
    .sort((a, b) => rank(a) - rank(b) || b.impactMonthly - a.impactMonthly || (a.due ?? "").localeCompare(b.due ?? ""));
}

/** Average price per unit of the same dishes in the first vs the last month of till data. */
export function priceDrift(data: RecordsByEntity): { change: number; months: number } | null {
  const items = data.sale.filter((s) => s.item && (s.quantity ?? 1) > 0 && s.net > 0);
  if (items.length < 200) return null;
  const ds = items.map((s) => s.occurredAt.slice(0, 10)).sort();
  const first = ds[0];
  const last = ds[ds.length - 1];
  const spanDays = (Date.parse(last) - Date.parse(first)) / 86400000;
  if (spanDays < 75) return null;
  const cut1 = new Date(Date.parse(first) + 30 * 86400000).toISOString().slice(0, 10);
  const cut2 = new Date(Date.parse(last) - 30 * 86400000).toISOString().slice(0, 10);
  const unit = (from: string, to: string) => {
    const m = new Map<string, { net: number; q: number }>();
    for (const s of items) {
      const d = s.occurredAt.slice(0, 10);
      if (d < from || d > to) continue;
      const x = m.get(s.item!) ?? { net: 0, q: 0 };
      x.net += s.net;
      x.q += s.quantity ?? 1;
      m.set(s.item!, x);
    }
    return m;
  };
  const a = unit(first, cut1);
  const b = unit(cut2, last);
  let w = 0;
  let ch = 0;
  for (const [k, x] of a) {
    const y = b.get(k);
    if (!y || x.q < 3 || y.q < 3) continue;
    const weight = x.net + y.net;
    ch += (y.net / y.q / (x.net / x.q) - 1) * weight;
    w += weight;
  }
  return w ? { change: ch / w, months: Math.round(spanDays / 30.4) } : null;
}
