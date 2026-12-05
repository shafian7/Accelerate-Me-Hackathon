import { addDays, withCalendar, type CalendarContext } from "../calendar";
import { calendarFor, locationOf } from "../context";
import { resolveBenchmarks } from "../benchmarks";
import type { SaleRecord } from "../canonical";
import { todayUk } from "../status";
import { loadAllRecords, overridesFor, readWorkspace, updateWorkspace, type ForecastSnapshot } from "../store";
import { getWeather } from "../weather";
import { forecastDemand, type OwnerEvent } from "./engine";
import { planStaffing } from "./staffing";

export interface ForecastCheck {
  weekStart: string;
  source: "saved" | "retrained";
  madeOn: string | null;
  days: { date: string; actual: number; p10: number; p50: number; p90: number }[];
  wape: number; // total absolute error ÷ total actual
  inside: number; // days that landed inside the likely range
}

/**
 * Loads the workspace, weather and owner events, then forecasts and plans staffing.
 * Without a chosen start date the plan starts today (or the day after the latest data, if later).
 */
export async function runForecast(start?: string, opts: { check?: boolean } = {}) {
  const ws = await readWorkspace();
  const data = await loadAllRecords(ws.datasets);
  const bench = resolveBenchmarks(ws.settings.businessType, overridesFor(ws));
  const dates = data.sale.map((s) => s.occurredAt.slice(0, 10)).sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const today = todayUk();
  const defaultStart = last && today > addDays(last, 1) ? today : last ? addDays(last, 1) : today;
  const begin = start ?? defaultStart;
  let weather: Awaited<ReturnType<typeof getWeather>> = { data: {}, note: null };
  const venue = ws.settings.venue;
  if (first) weather = await getWeather(first, addDays(begin > last ? begin : last, 15), locationOf(venue));
  const events = ws.settings.ownerEvents ?? [];
  // The venue's own bank holidays, school holidays and daylight (synchronous inside withCalendar).
  const cal = await calendarFor(venue);
  const forecast = withCalendar(cal, () => forecastDemand(data.sale, weather.data, events, weather.note, begin));
  const staffing = forecast.ok ? planStaffing(forecast.days, data.shift, bench.targetSplh, bench.minStaff) : null;

  let check: ForecastCheck | null = null;
  if (forecast.ok && !start) {
    if (opts.check !== false) check = latestWeekCheck(data.sale, weather.data, events, weather.note, ws.forecastLog ?? [], cal);
    await logForecast(last, today, forecast.days);
  }
  return { ws, bench, forecast, staffing, check, defaultStart };
}

/** Keep the forecast shown for this state of the data (one per data-through date, last 12). */
async function logForecast(dataThrough: string, today: string, days: { date: string; p10: number; p50: number; p90: number; closed: boolean }[]) {
  const ws = await readWorkspace();
  if ((ws.forecastLog ?? []).some((f) => f.dataThrough === dataThrough)) return;
  const snap: ForecastSnapshot = { madeOn: today, dataThrough, days: days.filter((d) => !d.closed).map(({ date, p10, p50, p90 }) => ({ date, p10: Math.round(p10), p50: Math.round(p50), p90: Math.round(p90) })) };
  await updateWorkspace((w) => {
    if ((w.forecastLog ?? []).some((f) => f.dataThrough === dataThrough)) return;
    w.forecastLog = [snap, ...(w.forecastLog ?? [])].slice(0, 12);
  });
}

/** How the forecast did on the latest full week (Mon–Sun) of actual sales. */
function latestWeekCheck(sales: SaleRecord[], weather: Parameters<typeof forecastDemand>[1], events: OwnerEvent[], note: string | null, log: ForecastSnapshot[], cal?: Partial<CalendarContext>): ForecastCheck | null {
  const daily = new Map<string, number>();
  for (const s of sales) daily.set(s.occurredAt.slice(0, 10), (daily.get(s.occurredAt.slice(0, 10)) ?? 0) + s.net);
  const days = [...daily.keys()].sort();
  if (days.length < 60) return null;
  const last = days[days.length - 1];
  const dow = (new Date(`${last}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekEnd = dow === 6 ? last : addDays(last, -(dow + 1));
  const weekStart = addDays(weekEnd, -6);
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((d) => daily.has(d));
  if (week.length < 5) return null;

  // Prefer the forecast that was actually shown before that week.
  const saved = log.filter((f) => f.dataThrough < weekStart).find((f) => week.every((d) => f.days.some((x) => x.date === d)));
  let preds: { date: string; p10: number; p50: number; p90: number }[];
  let source: ForecastCheck["source"] = "saved";
  let madeOn: string | null = saved?.madeOn ?? null;
  if (saved) preds = saved.days;
  else {
    // Otherwise: retrain on sales before that week only, and predict it blind.
    const before = sales.filter((s) => s.occurredAt.slice(0, 10) < weekStart);
    const f = withCalendar(cal, () => forecastDemand(before, weather, events, note, weekStart));
    if (!f.ok) return null;
    preds = f.days;
    source = "retrained";
    madeOn = null;
  }
  const rows = week.map((d) => {
    const p = preds.find((x) => x.date === d);
    return p ? { date: d, actual: daily.get(d)!, p10: p.p10, p50: p.p50, p90: p.p90 } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (rows.length < 5) return null;
  const act = rows.reduce((a, r) => a + r.actual, 0);
  return {
    weekStart,
    source,
    madeOn,
    days: rows,
    wape: act ? rows.reduce((a, r) => a + Math.abs(r.actual - r.p50), 0) / act : 0,
    inside: rows.filter((r) => r.actual >= r.p10 && r.actual <= r.p90).length,
  };
}
