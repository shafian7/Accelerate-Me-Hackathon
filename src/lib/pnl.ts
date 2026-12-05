import type { Insights } from "./analytics";
import { DELIVERY_RE } from "./analytics";
import type { EntityId, LedgerRecord, RecordsByEntity, SaleRecord } from "./canonical";
import { ENTITIES } from "./canonical";
import { classifyCost, COST_LINES, GROUP_LABELS, isIncome, labourCost, LINE, UK_RULES, type CostGroup, type LabourCost } from "./costModel";
import { menuEngineering, type MenuEngineering } from "./menu";
import { openHoursPerWeek, type VenueProfile } from "./venue";

/**
 * The restaurant P&L, per month, built from everything uploaded. Each line says how it was
 * found: measured (straight from the owner's files), derived (calculated from them, e.g.
 * employer NI from the rota), or estimated (a published rule of thumb, shown as such).
 */

export type Basis = "measured" | "derived" | "estimated";

export interface PnlLine {
  id: string;
  group: CostGroup;
  label: string;
  monthly: number;
  pctSales: number | null;
  basis: Basis;
  source: string;
  controllable: boolean;
  flag?: string | null;
  tip?: string;
}

export interface HiddenCost {
  id: string;
  label: string;
  monthly: number;
  basis: Basis;
  detail: string;
  /** Already inside a P&L line (e.g. waste is part of stock bought): shown, never subtracted twice. */
  inside: string | null;
}

export interface Pnl {
  hasData: boolean;
  period: { from: string; to: string; days: number };
  revenue: {
    netSales: number;
    byChannel: { channel: string; monthly: number; share: number }[];
    refunds: number;
    serviceCharge: number;
    tips: number;
  };
  lines: PnlLine[];
  groups: { id: CostGroup; label: string; monthly: number; pctSales: number | null }[];
  totals: {
    cogs: number;
    grossProfit: number;
    grossMarginPct: number | null;
    labour: number;
    primeCost: number;
    primeCostPct: number | null;
    operatingCosts: number;
    ebitda: number;
    ebitdaPct: number | null;
    financeCosts: number;
    netProfit: number;
    netMarginPct: number | null;
    /** Net profit after paying the owner for their hours at the National Living Wage. */
    trueProfit: number | null;
  };
  labour: LabourCost & { monthly: number };
  hidden: HiddenCost[];
  kpis: Kpi[];
  menu: MenuEngineering;
  /** Bank/accounts lines we couldn't sort, biggest first, for the owner to label. */
  unsorted: { description: string; monthly: number; count: number }[];
  /** Where two sources disagree (e.g. bank shows more energy than the overheads sheet). */
  checks: string[];
  coverage: { entity: EntityId; label: string; have: boolean; unlocks: string }[];
  ukRules: typeof UK_RULES;
}

export interface Kpi {
  id: string;
  label: string;
  value: number | null;
  unit: "gbp" | "pct" | "num" | "x";
  target?: string;
  good?: boolean | null;
  hint: string;
}

const MONTH = 365 / 12;
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Monthly rate of a set of dated amounts, over the span they cover (at least a week). */
function perMonthOver<T>(xs: T[], date: (x: T) => string, amount: (x: T) => number): number {
  if (!xs.length) return 0;
  const ds = xs.map(date).sort();
  const span = Math.max(7, dayDiff(ds[0], ds[ds.length - 1]) + 1);
  return (sum(xs, amount) / span) * MONTH;
}

const UNLOCKS: Record<EntityId, string> = {
  sale: "sales, covers, channel mix, profit by hour",
  shift: "wages, employer NI & pension, staffing by hour",
  cost: "rent, rates, energy and every fixed bill",
  purchase: "food & drink cost, waste, supplier price rises",
  marketing: "return on each campaign",
  recipe: "theoretical food cost, GP per dish, menu engineering",
  stockcount: "true cost of goods and unexplained stock loss",
  booking: "covers, no-shows, booking fees, table turns",
  payout: "real card fees and delivery-app take",
  payroll: "exact employer NI, pension and holiday pay",
  cashup: "cash shortfalls",
  ledger: "every other cost, sorted automatically, and a cross-check of the rest",
  review: "rating trend and what guests complain about",
};

export function buildPnl(data: RecordsByEntity, ins: Insights, venue: VenueProfile | undefined): Pnl {
  const days = ins.period.days;
  const from = ins.period.from;
  const to = ins.period.to;
  const monthly = (total: number) => (days ? (total / days) * MONTH : 0);
  const sales = data.sale.filter((s) => s.occurredAt.slice(0, 10) >= from && s.occurredAt.slice(0, 10) <= to);
  const netSalesM = ins.monthly.netSales;
  const pct = (m: number) => (netSalesM ? m / netSalesM : null);
  const lines: PnlLine[] = [];
  const hidden: HiddenCost[] = [];
  const checks: string[] = [];
  const add = (id: string, value: number, basis: Basis, source: string, opts: { label?: string; flag?: string | null } = {}) => {
    if (!(value > 0.5)) return;
    const def = LINE[id] ?? LINE.other;
    const existing = lines.find((l) => l.id === id && l.basis === basis && l.source === source);
    if (existing) {
      existing.monthly = r2(existing.monthly + value);
      existing.pctSales = pct(existing.monthly);
      return;
    }
    lines.push({ id, group: def.group, label: opts.label ?? def.label, monthly: r2(value), pctSales: pct(value), basis, source, controllable: def.controllable, flag: opts.flag ?? null, tip: def.tip });
  };
  const has = (id: string) => lines.some((l) => l.id === id);
  const hasGroup = (g: CostGroup) => lines.some((l) => l.group === g);

  /* ---------------- revenue ---------------- */
  const byChannel = new Map<string, number>();
  for (const s of sales) byChannel.set(channelName(s), (byChannel.get(channelName(s)) ?? 0) + s.net);
  const refundsM = ins.monthly.netSales ? monthly(ins.kpis.refunds) : 0;
  const serviceCharge = monthly(sum(sales, (s) => s.serviceCharge ?? 0));
  const tips = monthly(sum(sales, (s) => s.tip ?? 0));

  /* ---------------- cost of goods ---------------- */
  const bought = data.purchase.filter((p) => p.kind === "purchase");
  const counts = [...new Set(data.stockcount.map((c) => c.date))].sort();
  let cogsDone = false;
  if (counts.length >= 2 && bought.length) {
    // True cost of goods between the first and last stock take: opening + bought − closing.
    const open = counts[0];
    const close = counts[counts.length - 1];
    const val = (d: string) => sum(data.stockcount.filter((c) => c.date === d), (c) => c.value);
    const between = bought.filter((p) => p.date > open && p.date <= close);
    const span = Math.max(7, dayDiff(open, close));
    if (between.length) {
      const actual = val(open) + sum(between, (p) => p.amount) - val(close);
      const split = splitCogs(between);
      for (const [id, share] of Object.entries(split)) add(id, (actual * share * MONTH) / span, "measured", `stock takes ${open} → ${close} + purchases`);
      cogsDone = true;
    }
  }
  if (!cogsDone && bought.length) {
    const split = splitCogs(bought);
    const m = perMonthOver(bought, (p) => p.date, (p) => p.amount);
    for (const [id, share] of Object.entries(split)) add(id, m * share, "measured", "stock purchases");
    cogsDone = true;
    if (!data.stockcount.length) checks.push("Cost of goods uses what you bought, not what you used. Add two stock takes to get the true figure (and spot stock going missing).");
  }
  if (!cogsDone && ins.cogsSource === "items") {
    add("cogs-food", ins.monthly.netSales * (ins.kpis.cogs / Math.max(1, ins.kpis.netSales)), "measured", "item costs on the till");
    cogsDone = true;
  }

  /* ---------------- people ---------------- */
  const shiftsIn = data.shift.filter((s) => s.start.slice(0, 10) >= from && s.start.slice(0, 10) <= to && !s.planned);
  const shiftsUse = shiftsIn.length ? shiftsIn : data.shift.filter((s) => s.start.slice(0, 10) >= from && s.start.slice(0, 10) <= to);
  const payrollDays = data.payroll.length ? Math.max(28, spanOf(data.payroll.map((p) => p.periodStart ?? p.periodEnd).concat(data.payroll.map((p) => p.periodEnd)))) : 0;
  const labOpts = { employmentAllowance: venue?.employmentAllowance ?? true, labourOncost: 0.13 };
  const rotaLab = labourCost(shiftsUse, [], days, labOpts);
  const payLab = data.payroll.length ? labourCost([], data.payroll, payrollDays, labOpts) : null;
  // A payroll file for part of the team (or one short period) mustn't replace a rota that covers everyone.
  const payMonthly = payLab && payrollDays ? (payLab.wages / payrollDays) * MONTH : 0;
  const rotaMonthly = days ? (rotaLab.wages / days) * MONTH : 0;
  const usePayroll = !!payLab && (rotaLab.wages === 0 || payMonthly >= rotaMonthly * 0.6);
  if (payLab && !usePayroll) checks.push(`Your payroll file shows £${Math.round(payMonthly).toLocaleString("en-GB")}/month of pay but the rota shows £${Math.round(rotaMonthly).toLocaleString("en-GB")}, so it looks like part of the team or a short period. Wages use the rota until the payroll covers everyone.`);
  const lab = usePayroll ? payLab! : rotaLab;
  const labDays = lab.basis === "payroll" ? payrollDays : days;
  const lm = (x: number) => (labDays ? (x / labDays) * MONTH : 0);
  if (lab.wages > 0) {
    const src = lab.basis === "payroll" ? "payroll" : shiftsIn.length ? "timesheets" : "rota (planned hours)";
    add("labour-wages", lm(lab.wages), "measured", src);
    if (lab.basis === "payroll") {
      if (lab.employerNi) add("labour-paye", lm(lab.employerNi), "measured", "payroll", { label: "Employer NI" });
      if (lab.pension) add("labour-pension", lm(lab.pension), "measured", "payroll");
      if (!lab.employerNi) {
        const est = labourCost(shiftsUse, [], days, { employmentAllowance: venue?.employmentAllowance ?? true, labourOncost: 0 });
        if (est.employerNi) add("labour-paye", monthly(est.employerNi - est.employmentAllowance), "derived", "2026/27 NI rules on the rota", { label: "Employer NI" });
      }
    } else {
      add("labour-paye", lm(lab.employerNi - lab.employmentAllowance), "derived", `15% above £${UK_RULES.secondaryThresholdWeekly}/week per person${lab.employmentAllowance ? ", less Employment Allowance" : ""}`, { label: "Employer NI" });
      add("labour-pension", lm(lab.pension), "derived", "3% of qualifying earnings (auto-enrolment)");
      add("labour-wages", lm(lab.holiday), "derived", "12.07% holiday accrual on hourly pay", { label: "Holiday pay accrual" });
    }
    if (lab.belowNlw) checks.push(`${lab.belowNlw} shifts are paid below the £${UK_RULES.nationalLivingWage} National Living Wage (2026/27). Check ages/apprenticeships — underpaying is a legal risk, not a saving.`);
  }

  /* ---------------- fixed costs from the overheads sheet ---------------- */
  for (const c of data.cost) {
    const id = classifyCost(c.category, c.supplier) ?? "other";
    if (id.startsWith("ignore")) continue;
    const m = c.monthly + (c.pctOfSales ?? 0) * netSalesM;
    add(id, m, "measured", "overheads sheet", { label: id === "other" ? c.category : undefined });
  }

  /* ---------------- fees ---------------- */
  const card = data.payout.filter((p) => p.kind === "card");
  const delivery = data.payout.filter((p) => p.kind === "delivery");
  const bookingPay = data.payout.filter((p) => p.kind === "booking");
  // Statements are the real figure: they replace a fee typed into the overheads sheet.
  const replace = (id: string) => {
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].id === id) lines.splice(i, 1);
  };
  if (card.length) {
    replace("fee-card");
    add("fee-card", perMonthOver(card, (p) => p.date, (p) => p.fees), "measured", "card statements");
  } else if (!has("fee-card") && netSalesM) {
    const cashShare = sales.length && sales.some((s) => s.paymentMethod) ? sum(sales.filter((s) => /cash/i.test(s.paymentMethod ?? "")), (s) => s.net) / Math.max(1, sum(sales, (s) => s.net)) : 0.1;
    const inHouse = 1 - (ins.delivery.share ?? 0);
    add("fee-card", netSalesM * 1.2 * inHouse * (1 - cashShare) * 0.015, "estimated", "1.5% of card takings (typical UK small-merchant rate)");
  }
  if (delivery.length) {
    replace("fee-delivery");
    add("fee-delivery", perMonthOver(delivery, (p) => p.date, (p) => p.fees), "measured", "delivery-app statements");
    const adj = perMonthOver(delivery, (p) => p.date, (p) => p.adjustments);
    if (adj > 0.5) add("fee-delivery", adj, "measured", "delivery-app statements", { label: "Delivery refunds, offers & rejected orders" });
  } else if (ins.kpis.deliveryCommission > 0 && !has("fee-delivery")) add("fee-delivery", monthly(ins.kpis.deliveryCommission), "estimated", `${Math.round(ins.profile.deliveryCommission * 100)}% of delivery sales`);
  const bookingFees = sum(data.booking, (b) => b.fee ?? 0);
  if (bookingPay.length) add("fee-booking", perMonthOver(bookingPay, (p) => p.date, (p) => p.fees), "measured", "booking platform statements");
  else if (bookingFees > 0) add("fee-booking", perMonthOver(data.booking.filter((b) => b.fee), (b) => b.at.slice(0, 10), (b) => b.fee ?? 0), "measured", "booking export");

  /* ---------------- marketing ---------------- */
  if (ins.monthly.marketing > 0) add("mkt", ins.monthly.marketing, "measured", "marketing sheet");

  /* ---------------- cash ---------------- */
  const short = data.cashup.filter((c) => c.variance < 0);
  if (short.length) add("other", perMonthOver(data.cashup, (c) => c.date, (c) => Math.max(0, -c.variance)), "measured", "cash-ups", { label: "Cash shortages" });

  /* ---------------- bank / accounts fill the gaps ---------------- */
  const unsorted = new Map<string, { monthly: number; count: number }>();
  const ledgerOut = data.ledger.filter((l) => l.amount > 0 && !isIncome(l.account, l.description));
  if (ledgerOut.length) {
    const lspan = Math.max(28, spanOf(data.ledger.map((l) => l.date)));
    const byLine = new Map<string, LedgerRecord[]>();
    for (const l of ledgerOut) {
      const id = classifyCost(l.account, l.contact, l.description) ?? "other";
      if (id.startsWith("ignore")) continue;
      byLine.set(id, [...(byLine.get(id) ?? []), l]);
    }
    for (const [id, rows] of byLine) {
      const m = (sum(rows, (r) => r.amount) / lspan) * MONTH;
      const def = LINE[id];
      // Only fill lines no specific file covers; otherwise use the bank as a cross-check.
      const covered = (id !== "other" && has(id)) || (def.group === "cogs" && cogsDone) || (def.group === "labour" && lab.wages > 0);
      if (covered) {
        const mine = sum(lines.filter((l) => l.id === id), (l) => l.monthly);
        if (mine > 0 && m > mine * 1.25 && m - mine > 100) checks.push(`Your bank shows about £${Math.round(m).toLocaleString("en-GB")}/month on ${def.label.toLowerCase()}, but your other files add up to £${Math.round(mine).toLocaleString("en-GB")}. Something may be missing from the overheads sheet.`);
        continue;
      }
      if (id === "other") {
        for (const r of rows) {
          const k = (r.contact ?? r.description).slice(0, 60);
          const u = unsorted.get(k) ?? { monthly: 0, count: 0 };
          u.monthly += (r.amount / lspan) * MONTH;
          u.count++;
          unsorted.set(k, u);
        }
      }
      add(id, m, "measured", "bank / accounts");
    }
  }
  if (!cogsDone && !lines.some((l) => l.group === "cogs")) add("cogs-food", netSalesM * ins.profile.cogsPct, "estimated", `${Math.round(ins.profile.cogsPct * 100)}% of sales (rule of thumb — upload purchases or stock takes)`);
  if (!lab.wages && !hasGroup("labour") && netSalesM) checks.push("No wages yet: profit is overstated until you add a rota, timesheets or payroll.");

  /* ---------------- flags against rules of thumb ---------------- */
  for (const l of lines) {
    const def = LINE[l.id];
    const total = sum(lines.filter((x) => x.id === l.id), (x) => x.monthly);
    if (def?.maxPct && netSalesM && total / netSalesM > def.maxPct) l.flag = `Above the usual ${(def.maxPct * 100).toFixed(def.maxPct < 0.02 ? 1 : 0)}% of sales`;
  }

  /* ---------------- totals ---------------- */
  const g = (grp: CostGroup) => sum(lines.filter((l) => l.group === grp), (l) => l.monthly);
  const cogs = g("cogs");
  const labour = g("labour");
  const revenue = netSalesM + serviceCharge - refundsM;
  const grossProfit = revenue - cogs;
  const primeCost = cogs + labour;
  const finance = g("finance");
  const opCosts = sum(lines.filter((l) => !["cogs", "labour", "finance"].includes(l.group)), (l) => l.monthly);
  const ebitda = grossProfit - labour - opCosts;
  const netProfit = ebitda - finance;
  const ownerValue = venue?.ownerHoursWeekly ? venue.ownerHoursWeekly * UK_RULES.nationalLivingWage * (52 / 12) : null;

  const groups = (Object.keys(GROUP_LABELS) as CostGroup[])
    .map((id) => ({ id, label: GROUP_LABELS[id], monthly: r2(g(id)), pctSales: pct(g(id)) }))
    .filter((x) => x.monthly > 0);

  /* ---------------- hidden / off-paper costs ---------------- */
  if (ins.stock.waste.monthly > 0) hidden.push({ id: "waste", label: "Food thrown away (logged waste)", monthly: ins.stock.waste.monthly, basis: "measured", detail: `${ins.stock.waste.topItems.slice(0, 3).map((w) => w.item).join(", ")}`, inside: "Cost of goods" });
  const menu = menuEngineering(data, sales, ins);
  if (menu.theoretical && cogsDone && lines.some((l) => l.group === "cogs" && l.basis === "measured")) {
    const theoMonthly = monthly(menu.theoretical.cost) / Math.max(0.01, menu.theoretical.coverage);
    const gap = cogs - theoMonthly - ins.stock.waste.monthly;
    if (gap > 50)
      hidden.push({
        id: "stock-gap",
        label: "Stock you paid for that never reached a plate",
        monthly: r2(gap),
        basis: "derived",
        detail: `Actual cost of goods £${Math.round(cogs).toLocaleString("en-GB")}/mo vs £${Math.round(theoMonthly).toLocaleString("en-GB")}/mo the recipes say the dishes sold should use${ins.stock.waste.monthly ? `, after logged waste` : ""}. Usually over-portioning, unlogged waste, staff food or theft.`,
        inside: "Cost of goods",
      });
  }
  const discountsM = monthly(ins.kpis.discounts);
  if (discountsM > 0.5) hidden.push({ id: "discounts", label: "Discounts given", monthly: r2(discountsM), basis: "measured", detail: "Already taken off your sales.", inside: "Revenue" });
  const comps = monthly(sum(sales, (s) => (s.comp ?? 0) + (s.void ?? 0)));
  if (comps > 0.5) hidden.push({ id: "comps", label: "Comps & voids", monthly: r2(comps), basis: "measured", detail: "Food and drink rung through and then given away or voided.", inside: "Revenue" });
  const cust = customers(data, sales, ins);
  const noShow = data.booking.filter((b) => b.status === "no-show");
  if (noShow.length && cust.spendPerHead) {
    const m = perMonthOver(noShow, (b) => b.at.slice(0, 10), (b) => b.covers) * cust.spendPerHead * (1 - (cogs / Math.max(1, revenue))) * 0.5;
    hidden.push({ id: "no-shows", label: "No-shows (gross profit lost)", monthly: r2(m), basis: "derived", detail: `${noShow.length} no-show bookings × £${cust.spendPerHead.toFixed(2)} spend per head, after food cost, assuming half the empty seats were re-sold to walk-ins.`, inside: null });
  }
  const idle = idleLabour(ins);
  if (idle > 0.5) hidden.push({ id: "idle-labour", label: "Hours where wages beat sales", monthly: r2(idle), basis: "derived", detail: "Hours where sales didn't cover food and wages, before rent — usually too many staff early or late.", inside: "People" });
  const creep = sum(ins.stock.priceRises, (p) => p.monthlyImpact);
  if (creep > 0.5) hidden.push({ id: "supplier-creep", label: "Supplier price rises", monthly: r2(creep), basis: "measured", detail: ins.stock.priceRises.slice(0, 3).map((p) => `${p.item} +${Math.round(p.changePct * 100)}%`).join(", "), inside: "Cost of goods" });
  const turnover = staffTurnover(data, lab);
  if (turnover) hidden.push(turnover);
  if (ownerValue) hidden.push({ id: "owner-time", label: "Your own unpaid hours", monthly: r2(ownerValue), basis: "derived", detail: `${venue!.ownerHoursWeekly} h/week at the £${UK_RULES.nationalLivingWage} National Living Wage — what it would cost to pay someone to cover you.`, inside: null });
  const lastCount = counts[counts.length - 1];
  if (lastCount) {
    const v = sum(data.stockcount.filter((c) => c.date === lastCount), (c) => c.value);
    const daysCover = cogs ? v / (cogs / MONTH) : null;
    if (daysCover && daysCover > 10) hidden.push({ id: "stock-cash", label: "Cash sitting on the shelves", monthly: 0, basis: "measured", detail: `£${Math.round(v).toLocaleString("en-GB")} of stock on ${lastCount} — about ${Math.round(daysCover)} days' worth. 5–7 days is typical for fresh-led kitchens.`, inside: null });
  }

  /* ---------------- KPIs ---------------- */
  const hoursOpen = openHoursPerWeek(venue) ?? observedOpenHours(ins);
  const seats = venue?.seats ?? null;
  const tradingDays = new Set(sales.map((s) => s.occurredAt.slice(0, 10))).size;
  const fixed = opCosts + finance;
  const cm = revenue ? (revenue - cogs - labour * 0.5) / revenue : null; // half of wages treated as variable
  const kpis: Kpi[] = [
    { id: "prime", label: "Prime cost", value: pct(primeCost), unit: "pct", target: "≤ 60–65%", good: pct(primeCost) === null ? null : pct(primeCost)! <= 0.65, hint: "Food, drink and all-in wages as a share of sales: the number operators watch most." },
    { id: "food-cost", label: "Food & drink cost", value: pct(cogs), unit: "pct", target: `≈ ${Math.round(ins.profile.cogsPct * 100)}%`, good: pct(cogs) === null ? null : pct(cogs)! <= ins.profile.cogsPct + 0.02, hint: "Cost of goods ÷ net sales." },
    { id: "labour", label: "Wages incl. NI, pension & holiday", value: pct(labour), unit: "pct", target: `≤ ${Math.round(ins.profile.targetLabourPct * 100)}%`, good: pct(labour) === null || !labour ? null : pct(labour)! <= ins.profile.targetLabourPct + 0.02, hint: "All-in employment cost ÷ net sales." },
    { id: "ebitda", label: "Operating profit (EBITDA)", value: pct(ebitda), unit: "pct", target: "10–15% is healthy", good: pct(ebitda) === null ? null : pct(ebitda)! >= 0.1, hint: "What's left before loan costs and tax." },
    { id: "splh", label: "Sales per labour hour", value: lab.hours ? r2(netSalesM / lm(lab.hours)) : null, unit: "gbp", target: `≥ £${ins.profile.targetSplh}`, good: lab.hours ? netSalesM / lm(lab.hours) >= ins.profile.targetSplh : null, hint: "Net sales ÷ staff hours." },
    { id: "covers", label: "Covers a month", value: cust.covers ? Math.round(monthly(cust.covers)) : null, unit: "num", hint: cust.coversSource },
    { id: "sph", label: "Spend per head", value: cust.spendPerHead ? r2(cust.spendPerHead) : null, unit: "gbp", hint: "Net sales ÷ covers." },
    { id: "revpash", label: "Revenue per available seat-hour", value: seats && hoursOpen ? r2(netSalesM / ((seats * hoursOpen * 52) / 12)) : null, unit: "gbp", hint: seats ? "Net sales ÷ (seats × opening hours). Raise it by filling quiet hours or turning tables faster." : "Add your seat count in Venue settings to see this." },
    { id: "turns", label: "Table turns a day", value: seats && cust.covers && tradingDays ? r2(cust.covers / seats / tradingDays) : null, unit: "x", hint: "Covers ÷ seats ÷ trading days." },
    { id: "breakeven", label: "Break-even covers a day", value: cm && cm > 0 && cust.spendPerHead && tradingDays ? Math.ceil((fixed + labour * 0.5) / cm / (cust.covers ? ins.kpis.netSales / cust.covers : cust.spendPerHead) / ((tradingDays / Math.max(1, days)) * MONTH)) : null, unit: "num", hint: "Covers needed each trading day to pay every bill, counting the takeaway and delivery sales that come with them (half of wages treated as fixed)." },
    { id: "no-show", label: "No-show rate", value: data.booking.length ? sum(noShow, (b) => b.covers) / Math.max(1, sum(data.booking.filter((b) => b.status !== "cancelled"), (b) => b.covers)) : null, unit: "pct", target: "< 5%", good: data.booking.length ? sum(noShow, (b) => b.covers) / Math.max(1, sum(data.booking, (b) => b.covers)) < 0.05 : null, hint: "Booked covers that never arrived." },
    { id: "card-fee", label: "Card fees (effective)", value: card.length ? sum(card, (p) => p.fees) / Math.max(1, sum(card, (p) => p.gross ?? 0)) : null, unit: "pct", target: "≤ 1.2%", good: card.length ? sum(card, (p) => p.fees) / Math.max(1, sum(card, (p) => p.gross ?? 0)) <= 0.012 : null, hint: "Fees ÷ card takings, from your statements." },
    { id: "delivery-take", label: "Delivery-app take", value: delivery.length ? sum(delivery, (p) => p.fees + p.adjustments) / Math.max(1, sum(delivery, (p) => p.gross ?? 0)) : null, unit: "pct", hint: "Commission, fees, refunds and offers ÷ order value." },
    { id: "cash-var", label: "Cash over/short", value: data.cashup.length ? r2(sum(data.cashup, (c) => c.variance)) : null, unit: "gbp", good: data.cashup.length ? sum(data.cashup, (c) => c.variance) > -20 : null, hint: "Total counted minus expected across the cash-ups." },
    { id: "rating", label: "Average rating", value: data.review.length ? r2(sum(data.review, (r) => r.rating) / data.review.length) : null, unit: "num", target: "≥ 4.5★", good: data.review.length ? sum(data.review, (r) => r.rating) / data.review.length >= 4.5 : null, hint: "Across all imported reviews." },
  ];

  const coverage = (Object.keys(ENTITIES) as EntityId[]).map((e) => ({ entity: e, label: ENTITIES[e].plural, have: data[e].length > 0, unlocks: UNLOCKS[e] }));

  return {
    hasData: netSalesM > 0 || lines.length > 0,
    period: { from, to, days },
    revenue: {
      netSales: r2(netSalesM),
      byChannel: [...byChannel.entries()].map(([channel, v]) => ({ channel, monthly: r2(monthly(v)), share: ins.kpis.netSales ? v / ins.kpis.netSales : 0 })).sort((a, b) => b.monthly - a.monthly),
      refunds: r2(refundsM),
      serviceCharge: r2(serviceCharge),
      tips: r2(tips),
    },
    lines: lines.sort((a, b) => COST_LINES.findIndex((l) => l.group === a.group) - COST_LINES.findIndex((l) => l.group === b.group) || b.monthly - a.monthly),
    groups,
    totals: {
      cogs: r2(cogs),
      grossProfit: r2(grossProfit),
      grossMarginPct: revenue ? grossProfit / revenue : null,
      labour: r2(labour),
      primeCost: r2(primeCost),
      primeCostPct: pct(primeCost),
      operatingCosts: r2(opCosts),
      ebitda: r2(ebitda),
      ebitdaPct: pct(ebitda),
      financeCosts: r2(finance),
      netProfit: r2(netProfit),
      netMarginPct: pct(netProfit),
      trueProfit: ownerValue !== null ? r2(netProfit - ownerValue) : null,
    },
    labour: { ...lab, monthly: r2(labour) },
    hidden: hidden.sort((a, b) => b.monthly - a.monthly),
    kpis,
    menu,
    unsorted: [...unsorted.entries()].map(([description, v]) => ({ description, monthly: r2(v.monthly), count: v.count })).sort((a, b) => b.monthly - a.monthly).slice(0, 12),
    checks,
    coverage,
    ukRules: UK_RULES,
  };
}

/* ---------------- helpers ---------------- */

function spanOf(dates: string[]): number {
  const ds = dates.filter(Boolean).sort();
  return ds.length ? dayDiff(ds[0], ds[ds.length - 1]) + 1 : 0;
}

function channelName(s: SaleRecord): string {
  const c = s.channel ?? "";
  if (!c) return "In venue";
  if (DELIVERY_RE.test(c)) return /deliveroo/i.test(c) ? "Deliveroo" : /uber/i.test(c) ? "Uber Eats" : /just/i.test(c) ? "Just Eat" : "Delivery";
  if (/take ?away|to go|collect|pick.?up/i.test(c)) return "Takeaway & collection";
  if (/dine|eat in|for here|table|restaurant|in.?house/i.test(c)) return "Eat in";
  return c;
}

/** Share of purchases that is food, drink and packaging (by category/item/supplier text). */
function splitCogs(ps: { amount: number; category: string | null; item: string | null; supplier: string | null }[]): Record<string, number> {
  const tot = sum(ps, (p) => p.amount) || 1;
  const out: Record<string, number> = {};
  for (const p of ps) {
    const id = classifyCost(p.category, p.item, p.supplier);
    const k = id === "cogs-drink" || id === "cogs-packaging" ? id : "cogs-food";
    out[k] = (out[k] ?? 0) + p.amount / tot;
  }
  return out;
}

function customers(data: RecordsByEntity, sales: SaleRecord[], ins: Insights): { covers: number; spendPerHead: number | null; coversSource: string } {
  const tillCovers = sum(sales, (s) => s.covers ?? 0);
  if (tillCovers > 0) {
    const coveredSales = sum(sales.filter((s) => s.covers), (s) => s.net);
    return { covers: tillCovers, spendPerHead: coveredSales / tillCovers, coversSource: "From the covers on your till export." };
  }
  const seated = data.booking.filter((b) => (b.status === "seated" || b.status === "walk-in") && b.at.slice(0, 10) >= ins.period.from && b.at.slice(0, 10) <= ins.period.to);
  if (seated.length) {
    const covers = sum(seated, (b) => b.covers);
    const eatIn = sum(sales.filter((s) => !s.channel || !(DELIVERY_RE.test(s.channel) || /take ?away|collect|to go|pick ?up/i.test(s.channel))), (s) => s.net);
    return { covers, spendPerHead: covers ? eatIn / covers : null, coversSource: "Seated bookings and walk-ins from your booking system (walk-ins not booked are missed)." };
  }
  return { covers: 0, spendPerHead: ins.kpis.transactions ? ins.kpis.netSales / ins.kpis.transactions : null, coversSource: "No covers in your data yet — spend per head uses spend per bill." };
}

function idleLabour(ins: Insights): number {
  let weekly = 0;
  for (const h of ins.heatmaps) for (const c of h.cells) if (c.labour > 0 && c.contribution < 0) weekly += -c.contribution;
  return weekly * (52 / 12);
}

/** People who stopped appearing on the rota, and what replacing them costs (about 80 hours of a new starter's pay). */
function staffTurnover(data: RecordsByEntity, lab: LabourCost): HiddenCost | null {
  const shifts = data.shift.filter((s) => s.person && !s.planned);
  if (shifts.length < 30 || lab.hours <= 0) return null;
  const ds = shifts.map((s) => s.start.slice(0, 10)).sort();
  const first = ds[0];
  const last = ds[ds.length - 1];
  const span = dayDiff(first, last);
  if (span < 56) return null;
  const seen = new Map<string, { first: string; last: string }>();
  for (const s of shifts) {
    const d = s.start.slice(0, 10);
    const x = seen.get(s.person!) ?? { first: d, last: d };
    if (d < x.first) x.first = d;
    if (d > x.last) x.last = d;
    seen.set(s.person!, x);
  }
  const leavers = [...seen.values()].filter((x) => dayDiff(x.last, last) > 21 && dayDiff(first, x.first) >= 0).length;
  if (!leavers) return null;
  const avgRate = lab.wages / lab.hours;
  const perLeaver = 80 * avgRate;
  const monthly = ((leavers * perLeaver) / span) * MONTH;
  return { id: "turnover", label: "Staff leaving and being replaced", monthly: r2(monthly), basis: "estimated", detail: `${leavers} of ${seen.size} people stopped appearing on the rota in ${Math.round(span / 7)} weeks. Each replacement costs roughly 80 hours of pay in hiring, training and slower service (rule of thumb).`, inside: null };
}

function observedOpenHours(ins: Insights): number | null {
  const cells = ins.heatmaps.flatMap((h) => h.cells).filter((c) => c.sales > 0);
  return cells.length ? new Set(cells.map((c) => c.day * 24 + c.hour)).size : null;
}

export { norm as normName };
