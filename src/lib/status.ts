import { computeInsights, DELIVERY_RE, type Insights } from "./analytics";
import type { Benchmarks, BusinessType } from "./benchmarks";
import type { RecordsByEntity } from "./canonical";
import type { SeriesInfo } from "./history";

/**
 * Time-aware view of the business: what's up to date, how the latest week compares,
 * the week-by-week trend, and what changed since a few weeks ago — all computed from
 * the stored history, so it stays current as weekly uploads arrive.
 */

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
const mondayOf = (d: string) => addDays(d, -((new Date(ms(d)).getUTCDay() + 6) % 7));

/** Today's date in the UK. */
export const todayUk = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** The most recent Sunday strictly before today: a weekly upload should reach at least this far. */
export const lastCompletedSunday = (today: string) => addDays(mondayOf(today), -1);

export interface Freshness {
  entity: "sale" | "shift" | "purchase";
  label: string;
  through: string;
  daysAgo: number;
  due: boolean;
  missingFrom: string | null;
  missingTo: string | null;
}

export function freshness(series: SeriesInfo[], today: string): Freshness[] {
  const want = lastCompletedSunday(today);
  const out: Freshness[] = [];
  for (const entity of ["sale", "shift", "purchase"] as const) {
    const ends = series.filter((s) => s.entity === entity && s.to).map((s) => s.to!);
    if (!ends.length) continue;
    const through = ends.sort().at(-1)!;
    const due = through < want;
    out.push({
      entity,
      label: entity === "sale" ? "Sales" : entity === "shift" ? "Rota / timesheets" : "Supplier invoices",
      through,
      daysAgo: daysBetween(through, today),
      due,
      missingFrom: due ? addDays(through, 1) : null,
      missingTo: due ? want : null,
    });
  }
  return out;
}

export interface Week {
  start: string; // Monday
  end: string; // Sunday
  full: boolean; // every day of the week is inside the sales history
  sales: number;
  orders: number;
  wages: number | null; // null = no rota for that week
  wagesPct: number | null;
  stock: number;
  profit: number | null; // needs wages
}

/** Week-by-week figures (Mon–Sun) across the whole sales history. */
export function weeklyFigures(data: RecordsByEntity, ins: Insights): Week[] {
  if (!data.sale.length) return [];
  const sales = new Map<string, { net: number; cost: number; orders: number; delivery: number; days: Set<string> }>();
  let first = "9999", last = "";
  for (const s of data.sale) {
    const d = s.occurredAt.slice(0, 10);
    if (d < first) first = d;
    if (d > last) last = d;
    const w = mondayOf(d);
    const x = sales.get(w) ?? { net: 0, cost: 0, orders: 0, delivery: 0, days: new Set<string>() };
    x.net += s.net;
    x.cost += s.cost ?? s.net * ins.cogsRate;
    x.orders += s.orders ?? 0;
    if (s.channel && DELIVERY_RE.test(s.channel)) x.delivery += s.net;
    x.days.add(d);
    sales.set(w, x);
  }
  const wages = new Map<string, number>();
  for (const sh of data.shift) {
    const w = mondayOf(sh.start.slice(0, 10));
    wages.set(w, (wages.get(w) ?? 0) + sh.cost);
  }
  const fixedWeekly = ((ins.monthly.overheads + ins.monthly.marketing) * 12) / 52;
  const weeks: Week[] = [];
  for (let w = mondayOf(first); w <= last; w = addDays(w, 7)) {
    const x = sales.get(w);
    const end = addDays(w, 6);
    const net = x?.net ?? 0;
    const stock = ins.cogsSource === "items" ? x?.cost ?? 0 : net * ins.cogsRate;
    const wg = wages.has(w) ? wages.get(w)! : null;
    weeks.push({
      start: w,
      end,
      // A week counts only if it lies inside the history AND has trading on most days (gaps aren't £0 weeks).
      full: w >= first && end <= last && (x?.days.size ?? 0) >= 4,
      sales: net,
      orders: x?.orders ?? 0,
      wages: wg,
      wagesPct: wg !== null && net > 0 ? wg / net : null,
      stock,
      profit: wg === null ? null : net - stock - wg - fixedWeekly - (x?.delivery ?? 0) * ins.profile.deliveryCommission,
    });
  }
  return weeks;
}

export interface WeekComparison {
  latest: Week;
  previous: Week | null;
  average: { sales: number; wagesPct: number | null; profit: number | null } | null; // 4 weeks before latest
}

export function compareLatestWeek(weeks: Week[]): WeekComparison | null {
  const full = weeks.filter((w) => w.full);
  if (!full.length) return null;
  const latest = full[full.length - 1];
  const before = full.slice(0, -1);
  const prev4 = before.slice(-4);
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return {
    latest,
    previous: before.at(-1) ?? null,
    average: prev4.length ? { sales: avg(prev4.map((w) => w.sales))!, wagesPct: avg(prev4.map((w) => w.wagesPct)), profit: avg(prev4.map((w) => w.profit)) } : null,
  };
}

export interface Progress {
  since: string;
  then: { atStake: number; wagesPct: number | null; stockPct: number | null };
  now: { atStake: number; wagesPct: number | null; stockPct: number | null };
  fixed: { title: string; monthly: number }[];
  better: { title: string; from: number; to: number }[];
  worse: { title: string; from: number; to: number }[];
  added: { title: string; monthly: number }[];
}

/** Money leaks and key ratios now vs as they looked `weeksBack` weeks earlier (same rules, data up to then). */
export function progressSince(data: RecordsByEntity, ins: Insights, businessType: BusinessType, overrides: Partial<Benchmarks> | undefined, weeksBack = 4): Progress | null {
  const dates = data.sale.map((s) => s.occurredAt.slice(0, 10)).sort();
  if (!dates.length) return null;
  const last = dates[dates.length - 1];
  const cutoff = addDays(last, -7 * weeksBack);
  if (daysBetween(dates[0], cutoff) < 14) return null; // not enough history before the cutoff to judge
  const upTo = (d: string | null) => !d || d <= cutoff;
  const past = computeInsights(
    {
      ...data,
      sale: data.sale.filter((s) => upTo(s.occurredAt.slice(0, 10))),
      shift: data.shift.filter((s) => upTo(s.start.slice(0, 10))),
      purchase: data.purchase.filter((p) => upTo(p.date)),
      cost: data.cost,
      marketing: data.marketing.filter((m) => upTo(m.startDate)),
    },
    businessType,
    overrides,
  );
  if (!past.hasData) return null;
  const real = (l: { summary?: boolean }) => !l.summary; // the "overall wages %" summary isn't a separate leak
  const pastLeaks = new Map(past.leaks.filter(real).map((l) => [l.id, l]));
  const nowLeaks = new Map(ins.leaks.filter(real).map((l) => [l.id, l]));
  const ratio = (x: Insights) => ({
    atStake: x.totalLeakMonthly,
    wagesPct: x.kpis.labourPct,
    stockPct: x.kpis.netSales ? x.kpis.cogs / x.kpis.netSales : null,
  });
  const out: Progress = { since: cutoff, then: ratio(past), now: ratio(ins), fixed: [], better: [], worse: [], added: [] };
  for (const [id, p] of pastLeaks) {
    const n = nowLeaks.get(id);
    if (!n) out.fixed.push({ title: p.title, monthly: p.monthly });
    else if (n.monthly < p.monthly * 0.9) out.better.push({ title: n.title, from: p.monthly, to: n.monthly });
    else if (n.monthly > p.monthly * 1.1) out.worse.push({ title: n.title, from: p.monthly, to: n.monthly });
  }
  for (const [id, n] of nowLeaks) if (!pastLeaks.has(id)) out.added.push({ title: n.title, monthly: n.monthly });
  return out;
}
