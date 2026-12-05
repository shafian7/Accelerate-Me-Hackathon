import type { SaleRecord } from "../canonical";
import { addDays, calendarFeatures, dayDiff, eventsOn, occasionKey, weekday } from "../calendar";
import type { DayWeather } from "../weather";
import { fitGbm, predictGbm } from "./gbm";

/**
 * Daily demand forecasting.
 *
 * Three models compete on the venue's own history:
 *  - "Same weekday": average of the same weekday 2–5 weeks earlier
 *  - "Weekday pattern": recent sales level × the venue's weekday pattern
 *  - "Machine learning": gradient-boosted trees on calendar (Eid, Ramadan, bank
 *    holidays, term time, paydays, Christmas), real weather and recent trend,
 *    predicting each day relative to the recent sales level.
 * A rolling backtest (hide 14 days, predict, compare — 4 times) picks the
 * winner and gives the uncertainty range. Days are split into hours using the
 * venue's own hourly pattern for similar days (e.g. Ramadan days use past
 * Ramadan days, because trade moves to the evening).
 */

export const HORIZON = 14;
const MIN_ML_ROWS = 120;

export interface OwnerEvent {
  id: string;
  name: string;
  start: string;
  end: string;
  /** +0.3 = 30% busier, −0.5 = half as busy */
  change: number;
  fromHour?: number | null;
  toHour?: number | null;
  /** Treat these dates like a known event, using what the venue's history learned about it. */
  like?: EventLike | null;
}

export const EVENT_LIKE = { "eid-fitr": "Eid al-Fitr", "eid-adha": "Eid al-Adha", diwali: "Diwali", "bank-holiday": "Bank holiday" } as const;
export type EventLike = keyof typeof EVENT_LIKE;

export interface ForecastDay {
  date: string;
  dow: number;
  closed: boolean;
  events: string[];
  ownerEvents: string[];
  p10: number;
  p50: number;
  p90: number;
  /** What a normal day of this weekday would look like (for "vs usual"). */
  usual: number;
  hours: { hour: number; p50: number; p90: number }[];
  channels: { name: string; share: number }[];
  weather: DayWeather | null;
}

export type ModelId = "naive" | "pattern" | "ml";
export const MODEL_LABELS: Record<ModelId, string> = {
  naive: "Same weekday average",
  pattern: "Weekday pattern × recent level",
  ml: "Machine learning (boosted trees)",
};

export interface ForecastResult {
  ok: boolean;
  reason?: string;
  firstDate: string;
  lastDate: string;
  historyDays: number;
  method: ModelId;
  backtest: { model: ModelId; label: string; wape: number }[];
  accuracyNote: string;
  days: ForecastDay[];
  drivers: { label: string; share: number }[];
  effects: { label: string; ratio: number; n: number }[];
  weatherNote: string | null;
  mlNote: string | null;
  /** Past event days predicted a week ahead by each model, vs what happened. */
  eventChecks: { date: string; name: string; actual: number; naive: number | null; pattern: number | null; ml: number | null }[];
  /** Days between the last sales date and the first forecast day (0 = starts tomorrow). */
  gapDays: number;
}

interface Day {
  net: number;
  hours: number[];
  channels: Map<string, number>;
}

const FEATURE_LABELS = [
  "Day of week", "Season", "Season", "Season", "Bank holidays", "Eid al-Fitr", "Eid al-Adha", "Ramadan", "Ramadan",
  "Diwali", "Christmas", "Christmas", "University term", "Payday", "School holidays", "Occasions (Mother's Day, Valentine's…)", "Lunar New Year",
  "Dry January", "Daylight", "Temperature", "Rain", "Day of week", "Growth trend",
];

export function forecastDemand(sales: SaleRecord[], weather: Record<string, DayWeather>, ownerEvents: OwnerEvent[], weatherNote: string | null, start?: string): ForecastResult {
  // Owner says "this is Eid" (e.g. moon sighting moved it a day): those dates take that event's
  // learned effect, and the calendar's own guess for the same event in the horizon is dropped.
  const likeKey = new Map<string, string>();
  const likeKinds = new Set<string>();
  for (const ev of ownerEvents) {
    if (!ev.like) continue;
    likeKinds.add(ev.like);
    for (let d = ev.start, i = 0; d <= ev.end && i < 31; d = addDays(d, 1), i++) {
      likeKey.set(d, ev.like === "eid-fitr" ? `eid-fitr${Math.min(i, 2)}` : ev.like === "eid-adha" ? `eid-adha${Math.min(i, 1)}` : ev.like);
    }
  }
  const targetKey = (d: string) => {
    if (likeKey.has(d)) return likeKey.get(d)!;
    const k = eventKey(d);
    if (k && [...likeKinds].some((kind) => k.startsWith(kind))) return null;
    return k;
  };
  // ---- daily series ----
  const byDate = new Map<string, Day>();
  for (const s of sales) {
    const d = s.occurredAt.slice(0, 10);
    const day = byDate.get(d) ?? { net: 0, hours: new Array(24).fill(0), channels: new Map() };
    day.net += s.net;
    day.hours[Number(s.occurredAt.slice(11, 13))] += s.net;
    const ch = s.channel ?? "All";
    day.channels.set(ch, (day.channels.get(ch) ?? 0) + s.net);
    byDate.set(d, day);
  }
  const dates = [...byDate.keys()].sort();
  const empty: ForecastResult = { ok: false, eventChecks: [], gapDays: 0, firstDate: "", lastDate: "", historyDays: 0, method: "naive", backtest: [], accuracyNote: "", days: [], drivers: [], effects: [], weatherNote, mlNote: null };
  if (dates.length < 14) return { ...empty, reason: "Import at least 2 weeks of till data to forecast demand." };
  const first = dates[0];
  const last = dates[dates.length - 1];
  const span = dayDiff(first, last) + 1;
  const y = (d: string) => byDate.get(d)?.net ?? 0;
  const open = (d: string) => y(d) > 0;

  // ---- lag-safe features: only use data at least 14 days old ----
  const level = (d: string) => {
    let s = 0;
    let n = 0;
    for (let k = 14; k < 42; k++) {
      const x = addDays(d, -k);
      if (open(x)) { s += y(x); n++; }
    }
    return n >= 10 ? s / n : null;
  };
  const sameDow = (d: string) => {
    const xs = [14, 21, 28, 35].map((k) => addDays(d, -k)).filter(open).map(y);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const temps = Object.values(weather);
  const climate = (d: string): DayWeather => {
    const m = d.slice(5, 7);
    const same = Object.entries(weather).filter(([k]) => k.slice(5, 7) === m).map(([, w]) => w);
    const pool = same.length ? same : temps;
    if (!pool.length) return { tempMax: 12, rainMm: 2 };
    return { tempMax: pool.reduce((a, w) => a + w.tempMax, 0) / pool.length, rainMm: pool.reduce((a, w) => a + w.rainMm, 0) / pool.length };
  };
  const featuresOf = (d: string, lv: number, sd: number) => {
    const c = calendarFeatures(d);
    const w = weather[d] ?? climate(d);
    return [c.dow, c.month, c.doySin, c.doyCos, c.bankHoliday, c.eidFitr, c.eidAdha, c.ramadan, c.ramadanDay, c.diwali, c.christmas, c.festivePeriod, c.term, c.payday, c.schoolHoliday, c.occasion, c.lunarNewYear, c.dryJanuary, c.daylight, w.tempMax, w.rainMm, Math.log(sd / lv), dayDiff(first, d) / 365];
  };

  const rowsUpTo = (origin: string) => {
    const X: number[][] = [];
    const Y: number[] = [];
    for (const d of dates) {
      // Rare event days are left to the event layer, so the trees learn ordinary days.
      if (d > origin || !open(d) || eventKey(d)) continue;
      const lv = level(d);
      const sd = sameDow(d);
      if (!lv || !sd) continue;
      X.push(featuresOf(d, lv, sd));
      Y.push(Math.log(y(d) / lv));
    }
    return { X, Y };
  };
  const dowIndex = (origin: string) => {
    const sums = new Array(7).fill(0);
    const ns = new Array(7).fill(0);
    for (const d of dates) {
      if (d > origin || !open(d)) continue;
      const lv = level(d);
      if (!lv) continue;
      sums[weekday(d)] += y(d) / lv;
      ns[weekday(d)]++;
    }
    return sums.map((s, i) => (ns[i] ? s / ns[i] : 1));
  };

  /** Predicts targets (all within 14 days after origin) with every available model. */
  // Beyond 14 days there's no newer sales level: use the latest one for the same weekday.
  const anchorFor = (d: string, origin: string) => (dayDiff(origin, d) <= HORIZON ? d : addDays(origin, (weekday(d) - weekday(origin) + 7) % 7 || 7));
  const predictAll = (origin: string, targets: string[]) => {
    const idx = dowIndex(origin);
    const { X, Y } = rowsUpTo(origin);
    const gbm = X.length >= MIN_ML_ROWS ? fitGbm(X, Y) : null;
    const raw = (d: string) => {
      const a = anchorFor(d, origin);
      const lv = level(a);
      const sd = sameDow(a);
      const recentSame = [7, 14, 21, 28].map((k) => addDays(a, -k)).filter((x) => x <= origin && open(x)).map(y);
      const naive = sd ?? (recentSame.length ? recentSame.reduce((s, v) => s + v, 0) / recentSame.length : null);
      return {
        naive,
        pattern: lv ? lv * idx[weekday(d)] : null,
        ml: gbm && lv && sd ? lv * Math.exp(predictGbm(gbm, featuresOf(d, lv, sd))) : null,
      } as Record<ModelId, number | null>;
    };

    // Event layer: rare days (Eid, Diwali, Boxing Day…) happen too seldom for any model to
    // learn. For each event, measure how far each model was off on its past occurrences
    // (before the origin) and correct by that ratio, shrunk towards 1 when examples are few.
    const ratios = new Map<string, Record<ModelId, number[]>>();
    for (const d of dates) {
      if (d > origin || !open(d)) continue;
      const key = eventKey(d);
      if (!key) continue;
      const p = raw(d);
      const r = ratios.get(key) ?? { naive: [], pattern: [], ml: [] };
      for (const m of ["naive", "pattern", "ml"] as ModelId[]) if (p[m]) r[m].push(y(d) / p[m]!);
      ratios.set(key, r);
    }
    const factor = (key: string | null, m: ModelId) => {
      const r = key ? ratios.get(key)?.[m] : undefined;
      if (!r?.length) return 1;
      const mean = Math.exp(r.reduce((s, v) => s + Math.log(v), 0) / r.length);
      return 1 + (mean - 1) * (r.length / (r.length + 0.3));
    };
    return {
      gbm,
      rows: X.length,
      preds: targets.map((d) => {
        const p = raw(d);
        const key = targetKey(d);
        const out = {} as Record<ModelId, number | null>;
        for (const m of ["naive", "pattern", "ml"] as ModelId[]) out[m] = p[m] === null ? null : p[m]! * factor(key, m);
        return out;
      }),
    };
  };

  // ---- rolling backtest ----
  const errs: Record<ModelId, { abs: number; act: number; logs: number[] }> = { naive: { abs: 0, act: 0, logs: [] }, pattern: { abs: 0, act: 0, logs: [] }, ml: { abs: 0, act: 0, logs: [] } };
  let windows = 0;
  for (let k = 1; k <= 4; k++) {
    const origin = addDays(last, -HORIZON * k);
    if (dayDiff(first, origin) < 56) break;
    const targets = Array.from({ length: HORIZON }, (_, i) => addDays(origin, i + 1)).filter(open);
    const { preds } = predictAll(origin, targets);
    targets.forEach((d, i) => {
      for (const m of ["naive", "pattern", "ml"] as ModelId[]) {
        const p = preds[i][m];
        if (p === null) continue;
        errs[m].abs += Math.abs(y(d) - p);
        errs[m].act += y(d);
        errs[m].logs.push(Math.log(y(d) / p));
      }
    });
    windows++;
  }
  const backtest = (["naive", "pattern", "ml"] as ModelId[])
    .filter((m) => errs[m].act > 0 && errs[m].logs.length >= windows * 5)
    .map((m) => ({ model: m, label: MODEL_LABELS[m], wape: errs[m].abs / errs[m].act }))
    .sort((a, b) => a.wape - b.wape);

  // ---- final forecast from the last date ----
  const firstTarget = start && start > last ? start : addDays(last, 1);
  const targets = Array.from({ length: HORIZON }, (_, i) => addDays(firstTarget, i));
  const final = predictAll(last, targets);
  let method: ModelId = backtest[0]?.model ?? (final.preds.some((p) => p.pattern !== null) ? "pattern" : "naive");
  if (final.preds.every((p) => p[method] === null)) method = "naive";
  const logs = errs[method].logs.length >= 10 ? errs[method].logs : [];
  const q = (p: number) => {
    if (!logs.length) return p < 0.5 ? -0.25 : 0.25; // no backtest yet: wide, honest range
    const s = [...logs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
  };
  const q10 = q(0.1);
  const q90 = q(0.9);

  // ---- closures: dates the venue was closed last year, or weekdays never open recently ----
  const recent = dates.filter((d) => dayDiff(d, last) < 56);
  const dowOpen = new Array(7).fill(0);
  for (const d of recent) if (open(d)) dowOpen[weekday(d)]++;
  const closedOn = (d: string) => {
    // Same calendar date last year fell inside the history but had no sales (e.g. Christmas Day).
    const lastYear = `${+d.slice(0, 4) - 1}${d.slice(4)}`;
    if (lastYear >= first && lastYear <= last && !open(lastYear) && open(addDays(lastYear, -1))) return true;
    return dowOpen[weekday(d)] === 0 && recent.length >= 28;
  };

  // ---- hourly and channel split from similar past days ----
  const pickSimilar = (d: string) => {
    const c = calendarFeatures(d);
    const past = dates.filter((x) => open(x));
    const key = targetKey(d);
    if (key === "eid-fitr0" || key === "eid-adha0" || key === "diwali") {
      const xs = past.filter((x) => eventKey(x) === key);
      if (xs.length) return xs;
    }
    if (c.ramadan) {
      const xs = past.filter((x) => calendarFeatures(x).ramadan === 1);
      if (xs.length >= 5) return xs;
    }
    return past.filter((x) => weekday(x) === weekday(d) && dayDiff(x, last) < 63).slice(-8);
  };

  const usualIdx = dowIndex(last);
  const days: ForecastDay[] = targets.map((d, i) => {
    const p = final.preds[i];
    const base = p[method] ?? p.pattern ?? p.naive ?? 0;
    const lv = level(anchorFor(d, last));
    const usual = lv ? lv * usualIdx[weekday(d)] : base;
    const similar = pickSimilar(d);
    const hourTot = new Array(24).fill(0);
    const chTot = new Map<string, number>();
    for (const x of similar) {
      const day = byDate.get(x)!;
      day.hours.forEach((v, h) => (hourTot[h] += v));
      for (const [k, v] of day.channels) chTot.set(k, (chTot.get(k) ?? 0) + v);
    }
    const tot = hourTot.reduce((a, b) => a + b, 0) || 1;
    const chSum = [...chTot.values()].reduce((a, b) => a + b, 0) || 1;
    let hours = hourTot.map((v, h) => ({ hour: h, p50: (base * v) / tot, p90: (base * Math.exp(q90) * v) / tot })).filter((h) => h.p50 > 0.5);

    // Owner adjustments (e.g. "Eid next Thursday, expect 2x after 6pm").
    const applied: string[] = [];
    for (const ev of ownerEvents) {
      if (d < ev.start || d > ev.end) continue;
      applied.push(`${ev.name} (${ev.like && !ev.change ? `like past ${EVENT_LIKE[ev.like]}` : `${ev.change >= 0 ? "+" : ""}${Math.round(ev.change * 100)}%`}${ev.fromHour != null ? ` ${String(ev.fromHour).padStart(2, "0")}:00–${String((ev.toHour ?? 23) + 1).padStart(2, "0")}:00` : ""})`);
      hours = hours.map((h) => (ev.fromHour == null || (h.hour >= ev.fromHour && h.hour <= (ev.toHour ?? 23)) ? { ...h, p50: h.p50 * (1 + ev.change), p90: h.p90 * (1 + ev.change) } : h));
    }
    hours = hours.filter((h) => h.p50 > 0.5);
    const closed = closedOn(d) || !hours.length;
    const p50 = closed ? 0 : hours.reduce((a, h) => a + h.p50, 0);
    const ratio = base ? p50 / base : 1;
    return {
      date: d,
      dow: weekday(d),
      closed,
      events: likeKinds.size ? eventsOn(d).filter((e) => ![...likeKinds].some((k) => e.startsWith(EVENT_LIKE[k as EventLike]))) : eventsOn(d),
      ownerEvents: applied,
      p10: closed ? 0 : base * Math.exp(q10) * ratio,
      p50,
      p90: closed ? 0 : base * Math.exp(q90) * ratio,
      usual,
      hours: closed ? [] : hours,
      channels: [...chTot.entries()].map(([name, v]) => ({ name, share: v / chSum })).sort((a, b) => b.share - a.share),
      weather: weather[d] ?? null,
    };
  });

  // ---- event check: predict past Eid / Ramadan / bank-holiday days from a week before ----
  const eventChecks: ForecastResult["eventChecks"] = [];
  for (const d of dates) {
    const names = eventsOn(d).filter((e) => /^Eid al-(Fitr|Adha)$|^Diwali$|^Bank holiday$/.test(e));
    if (!names.length || !open(d)) continue;
    const origin = addDays(d, -7);
    if (rowsUpTo(origin).X.length < MIN_ML_ROWS) continue;
    const p = predictAll(origin, [d]).preds[0];
    eventChecks.push({ date: d, name: names.join(", "), actual: y(d), naive: p.naive, pattern: p.pattern, ml: p.ml });
  }

  // ---- explanations ----
  const drivers: { label: string; share: number }[] = [];
  if (final.gbm && method === "ml") {
    const byLabel = new Map<string, number>();
    final.gbm.gain.forEach((g, j) => byLabel.set(FEATURE_LABELS[j], (byLabel.get(FEATURE_LABELS[j]) ?? 0) + g));
    const total = [...byLabel.values()].reduce((a, b) => a + b, 0) || 1;
    for (const [label, g] of byLabel) if (g / total >= 0.02) drivers.push({ label, share: g / total });
    drivers.sort((a, b) => b.share - a.share);
  }
  const effects = historicalEffects(dates, y, open, level, usualIdx, weather);

  const best = backtest.find((b) => b.model === method);
  const accuracyNote = best
    ? `Tested on the last ${windows * HORIZON} days (hidden from the model, then predicted ${HORIZON} days ahead): daily sales were off by ${Math.round(best.wape * 100)}% on average.`
    : "Not enough history to test accuracy yet — treat these as rough estimates. Accuracy is measured automatically once there are ~10 weeks of data.";
  const mlNote = final.rows < MIN_ML_ROWS ? `Machine learning switches on with about ${Math.ceil((MIN_ML_ROWS + 42) / 30)} months of till history (you have ${Math.round(span / 30)}); simpler models are used until then.` : null;

  return { ok: true, eventChecks, gapDays: dayDiff(last, firstTarget) - 1, firstDate: first, lastDate: last, historyDays: span, method, backtest, accuracyNote, days, drivers, effects, weatherNote, mlNote };
}

/** Rare-event key for the event layer (null = ordinary day). */
function eventKey(d: string): string | null {
  const c = calendarFeatures(d);
  if (c.eidFitr >= -1 && c.eidFitr <= 2) return `eid-fitr${c.eidFitr}`;
  if (c.eidAdha >= 0 && c.eidAdha <= 1) return `eid-adha${c.eidAdha}`;
  if (c.diwali === 0) return "diwali";
  const md = d.slice(5);
  if (md === "12-24" || md === "12-26" || md === "12-31" || md === "01-01") return `xmas-${md}`;
  if (c.bankHoliday) return "bank-holiday";
  return occasionKey(d);
}

/** Measured in the venue's own data: how much busier was X than a normal day of the same weekday? */
function historicalEffects(
  dates: string[],
  y: (d: string) => number,
  open: (d: string) => boolean,
  level: (d: string) => number | null,
  idx: number[],
  weather: Record<string, DayWeather>,
) {
  const groups: Record<string, number[]> = {};
  const push = (k: string, v: number) => (groups[k] ??= []).push(v);
  for (const d of dates) {
    if (!open(d)) continue;
    const lv = level(d);
    if (!lv) continue;
    const r = y(d) / (lv * idx[weekday(d)]);
    const c = calendarFeatures(d);
    if (c.eidFitr === 0) push("Eid al-Fitr (the day)", r);
    if (c.eidFitr === 1) push("Day after Eid al-Fitr", r);
    if (c.eidAdha === 0) push("Eid al-Adha (the day)", r);
    if (c.ramadan) push("Ramadan days", r);
    if (c.diwali === 0) push("Diwali", r);
    if (c.bankHoliday) push("Bank holidays", r);
    if (c.payday) push("Payday Fri/Sat", r);
    if (c.festivePeriod) push("December before Christmas", r);
    if (c.schoolHoliday && !c.christmas) push("School holidays", r);
    if (c.dryJanuary) push("January (Dry January)", r);
    const occ = occasionKey(d);
    if (occ === "mothers-day") push("Mother's Day", r);
    if (occ === "valentines") push("Valentine's Day", r);
    if (occ === "fathers-day") push("Father's Day", r);
    const w = weather[d];
    if (w && w.rainMm >= 5) push("Rainy days (5mm+)", r);
    if (w && w.tempMax >= 22) push("Warm days (22°C+)", r);
    push(c.term ? "University term" : "University holidays", r);
  }
  return Object.entries(groups)
    .map(([label, rs]) => ({ label, ratio: rs.reduce((a, b) => a + b, 0) / rs.length, n: rs.length }))
    .filter((e) => Math.abs(e.ratio - 1) >= 0.03)
    .sort((a, b) => Math.abs(b.ratio - 1) - Math.abs(a.ratio - 1));
}

