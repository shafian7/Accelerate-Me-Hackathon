import type { Nation } from "./venue";

/**
 * Calendar features for demand forecasting, for the venue's own part of the UK.
 * Bank holidays: gov.uk/bank-holidays.json per nation (fetched; England & Wales list below is the fallback).
 * Religious dates depend on moon sighting and are approximate (±1 day);
 * school holidays vary by council and are approximate (±a few days);
 * university terms are approximate Manchester semesters and only used for venues near a campus.
 * Owners can add or correct events on the Forecast page.
 */

export const BANK_HOLIDAYS = new Set([
  "2025-01-01", "2025-04-18", "2025-04-21", "2025-05-05", "2025-05-26", "2025-08-25", "2025-12-25", "2025-12-26",
  "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
  "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28",
]);

/** [first day of Ramadan, Eid al-Fitr] — approximate UK dates. */
const RAMADAN: [string, string][] = [
  ["2025-03-01", "2025-03-30"],
  ["2026-02-18", "2026-03-20"],
  ["2027-02-08", "2027-03-10"],
  ["2028-01-28", "2028-02-26"],
];
const EID_AL_ADHA = ["2025-06-06", "2026-05-27", "2027-05-16", "2028-05-05"];
const DIWALI = ["2025-10-20", "2026-11-08", "2027-10-29", "2028-10-17"];
const LUNAR_NEW_YEAR = ["2024-02-10", "2025-01-29", "2026-02-17", "2027-02-06", "2028-01-26"];

/** Approximate Manchester university teaching periods. */
const TERMS: [string, string][] = [
  ["2024-09-23", "2024-12-13"], ["2025-01-27", "2025-04-04"], ["2025-04-28", "2025-06-06"],
  ["2025-09-22", "2025-12-12"], ["2026-01-26", "2026-03-27"], ["2026-04-20", "2026-06-05"],
  ["2026-09-21", "2026-12-11"], ["2027-01-25", "2027-03-19"], ["2027-04-12", "2027-06-04"],
];

export interface CalendarEvent {
  date: string;
  name: string;
}

/* ---------- where the venue is ---------- */

export interface CalendarContext {
  nation: Nation;
  bankHolidays: Set<string>;
  /** Near a university: term dates move trade. */
  studentArea: boolean;
  lat: number;
}

const DEFAULT_CTX: CalendarContext = { nation: "england", bankHolidays: BANK_HOLIDAYS, studentArea: true, lat: 53.48 };
let ctx: CalendarContext = DEFAULT_CTX;

/**
 * Runs `fn` with the calendar of a given venue. `fn` must be synchronous: the forecast is,
 * so no other request can see this venue's calendar in between.
 */
export function withCalendar<T>(c: Partial<CalendarContext> | null | undefined, fn: () => T): T {
  const prev = ctx;
  ctx = { ...DEFAULT_CTX, ...(c ?? {}) };
  try {
    return fn();
  } finally {
    ctx = prev;
  }
}

/* ---------- date helpers ---------- */

const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const dayDiff = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
export function addDays(d: string, n: number) {
  return new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
}
export const weekday = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7; // Mon = 0

const within = (d: string, [a, b]: [string, string]) => d >= a && d <= b;
const nearest = (d: string, list: string[]) => list.reduce((best, x) => (Math.abs(dayDiff(x, d)) < Math.abs(best) ? dayDiff(x, d) : best), 999);
const iso = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day)).toISOString().slice(0, 10);

function lastFridayOfMonth(d: string) {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7);
  const last = new Date(Date.UTC(y, m, 0));
  while (last.getUTCDay() !== 5) last.setUTCDate(last.getUTCDate() - 1);
  return last.toISOString().slice(0, 10);
}

/** n-th given weekday (0 = Mon) of a month; n = -1 for the last one. */
function nthWeekday(y: number, m: number, wd: number, n: number) {
  if (n > 0) {
    const first = iso(y, m, 1);
    const offset = (wd - weekday(first) + 7) % 7;
    return addDays(first, offset + (n - 1) * 7);
  }
  const last = iso(y, m + 1, 0);
  return addDays(last, -((weekday(last) - wd + 7) % 7));
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** UK occasions that move restaurant trade, for a year. */
function occasions(y: number): Record<string, string> {
  const e = easter(y);
  return {
    [`${y}-02-14`]: "Valentine's Day",
    [addDays(e, -21)]: "Mother's Day",
    [addDays(e, -47)]: "Pancake Day",
    [addDays(e, -2)]: "Good Friday",
    [e]: "Easter Sunday",
    [nthWeekday(y, 6, 6, 3)]: "Father's Day",
    [`${y}-10-31`]: "Halloween",
    [`${y}-11-05`]: "Bonfire Night",
    [addDays(nthWeekday(y, 11, 3, 4), 1)]: "Black Friday",
    [`${y}-12-24`]: "Christmas Eve",
    [`${y}-12-31`]: "New Year's Eve",
    [`${y}-01-25`]: "Burns Night",
    [`${y}-03-17`]: "St Patrick's Day",
    [`${y}-03-01`]: "St David's Day",
    [`${y}-11-30`]: "St Andrew's Day",
  };
}
const OCCASION_CODE: Record<string, number> = {
  "Valentine's Day": 1, "Mother's Day": 2, "Father's Day": 3, "Easter Sunday": 4, "Good Friday": 4, Halloween: 5, "Bonfire Night": 6, "Black Friday": 7,
  "Pancake Day": 8, "Burns Night": 9, "St Patrick's Day": 10, "St David's Day": 11, "St Andrew's Day": 12, "Christmas Eve": 13, "New Year's Eve": 14,
};
/** Regional days only count where they're celebrated. */
const REGIONAL: Record<string, Nation[]> = { "Burns Night": ["scotland"], "St Andrew's Day": ["scotland"], "St David's Day": ["wales"], "St Patrick's Day": ["northern-ireland", "england", "scotland", "wales"] };

export function occasionOn(d: string): string | null {
  const o = occasions(+d.slice(0, 4))[d];
  if (!o) return null;
  const where = REGIONAL[o];
  return !where || where.includes(ctx.nation) ? o : null;
}

/** Approximate state-school holidays (they vary by council by a few days). */
export function schoolHoliday(d: string, nation: Nation = ctx.nation): boolean {
  const y = +d.slice(0, 4);
  const md = d.slice(5);
  const e = easter(y);
  if (md >= "12-20" || md <= "01-04") return true;
  if (within(d, [addDays(e, -9), addDays(e, 8)])) return true;
  if (nation === "scotland") {
    if (md >= "06-27" && md <= "08-17") return true;
    if (md >= "10-11" && md <= "10-25") return true;
    if (md >= "02-13" && md <= "02-17") return true;
    return false;
  }
  if (nation === "northern-ireland") {
    if (md >= "07-01" && md <= "08-31") return true;
  } else if (md >= "07-22" && md <= "09-02") return true;
  const feb = nthWeekday(y, 2, 0, 3);
  if (within(d, [feb, addDays(feb, 6)])) return true;
  const may = nthWeekday(y, 5, 0, -1);
  if (within(d, [may, addDays(may, 6)])) return true;
  const oct = nthWeekday(y, 10, 0, -1);
  if (within(d, [oct, addDays(oct, 6)])) return true;
  return false;
}

/** Hours of daylight at the venue's latitude (sunny evenings fill terraces; dark ones empty streets). */
export function daylightHours(d: string, lat = ctx.lat) {
  const n = dayDiff(`${d.slice(0, 4)}-01-01`, d) + 1;
  const decl = (23.44 * Math.PI) / 180 * Math.sin((2 * Math.PI * (284 + n)) / 365);
  const phi = (lat * Math.PI) / 180;
  const x = Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(decl)));
  return (2 * Math.acos(x) * 180) / Math.PI / 15;
}

/** Numeric calendar features for one date. */
export function calendarFeatures(d: string) {
  const eidFitr = nearest(d, RAMADAN.map((r) => r[1]));
  const eidAdha = nearest(d, EID_AL_ADHA);
  const diwali = nearest(d, DIWALI);
  const lny = nearest(d, LUNAR_NEW_YEAR);
  const ramadan = RAMADAN.find((r) => d >= r[0] && d < r[1]);
  const doy = dayDiff(`${d.slice(0, 4)}-01-01`, d);
  const md = d.slice(5);
  const occ = occasionOn(d);
  const payFri = lastFridayOfMonth(d);
  return {
    dow: weekday(d),
    month: +d.slice(5, 7),
    doySin: Math.sin((2 * Math.PI * doy) / 365.25),
    doyCos: Math.cos((2 * Math.PI * doy) / 365.25),
    bankHoliday: ctx.bankHolidays.has(d) ? 1 : 0,
    // Offsets let the model learn the eve, the day and the days after.
    eidFitr: Math.abs(eidFitr) <= 3 ? eidFitr : 9,
    eidAdha: Math.abs(eidAdha) <= 3 ? eidAdha : 9,
    ramadan: ramadan ? 1 : 0,
    ramadanDay: ramadan ? dayDiff(ramadan[0], d) + 1 : 0,
    diwali: Math.abs(diwali) <= 2 ? diwali : 9,
    lunarNewYear: Math.abs(lny) <= 2 ? lny : 9,
    christmas: md >= "12-24" || md <= "01-01" ? 1 : 0,
    festivePeriod: md >= "12-01" && md <= "12-23" ? 1 : 0,
    term: ctx.studentArea ? (TERMS.some((t) => within(d, t)) ? 1 : 0) : 1,
    payday: d === payFri || dayDiff(payFri, d) === 1 ? 1 : 0,
    schoolHoliday: schoolHoliday(d) ? 1 : 0,
    occasion: occ ? OCCASION_CODE[occ] ?? 0 : 0,
    dryJanuary: md >= "01-02" && md <= "01-31" ? 1 : 0,
    daylight: Math.round(daylightHours(d) * 10) / 10,
  };
}

export type CalendarFeatures = ReturnType<typeof calendarFeatures>;

/** Human-readable events on a date (for labels and explanations). */
export function eventsOn(d: string): string[] {
  const f = calendarFeatures(d);
  const out: string[] = [];
  if (f.bankHoliday) out.push("Bank holiday");
  const occ = occasionOn(d);
  if (occ) out.push(occ);
  if (f.eidFitr === 0) out.push("Eid al-Fitr");
  else if (f.eidFitr === -1) out.push("Eid al-Fitr eve");
  else if (f.eidFitr > 0 && f.eidFitr <= 2) out.push(`Eid al-Fitr +${f.eidFitr}`);
  if (f.eidAdha === 0) out.push("Eid al-Adha");
  else if (f.eidAdha > 0 && f.eidAdha <= 2) out.push(`Eid al-Adha +${f.eidAdha}`);
  if (f.ramadan) out.push(`Ramadan (day ${f.ramadanDay})`);
  if (f.diwali === 0) out.push("Diwali");
  if (f.lunarNewYear === 0) out.push("Lunar New Year");
  if (f.christmas) out.push("Christmas period");
  if (f.payday) out.push("Payday weekend");
  if (f.schoolHoliday && !f.christmas) out.push("School holidays");
  if (ctx.studentArea && !f.term && !f.christmas) out.push("University holidays");
  return out;
}

const HEADLINE = /^(Eid al-Fitr|Eid al-Adha|Diwali|Bank holiday|Lunar New Year|Valentine's Day|Mother's Day|Father's Day|Easter Sunday|Good Friday|Halloween|Bonfire Night|Black Friday|Christmas Eve|New Year's Eve|Burns Night|St Patrick's Day|St David's Day|St Andrew's Day|Pancake Day)$/;

/** Known calendar events in [from, to] (for prompts and labels). */
export function upcomingEvents(from: string, to: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  let wasSchool = schoolHoliday(addDays(from, -1));
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const name of eventsOn(d)) {
      if (HEADLINE.test(name) || name === "Ramadan (day 1)") out.push({ date: d, name: name === "Ramadan (day 1)" ? "Ramadan starts" : name });
    }
    const isSchool = schoolHoliday(d);
    if (isSchool && !wasSchool && !(d.slice(5) >= "12-20" || d.slice(5) <= "01-04")) out.push({ date: d, name: "School holidays start (approx.)" });
    wasSchool = isSchool;
  }
  return out;
}

/** Keys used to learn and apply the effect of annual occasions in the forecast's event layer. */
export function occasionKey(d: string): string | null {
  const o = occasionOn(d);
  if (o === "Mother's Day") return "mothers-day";
  if (o === "Valentine's Day") return "valentines";
  if (o === "Father's Day") return "fathers-day";
  if (o === "Easter Sunday" || o === "Good Friday") return "easter";
  return null;
}
