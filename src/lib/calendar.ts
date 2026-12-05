/**
 * Calendar features for demand forecasting (England & Wales, Manchester).
 * Bank holidays: gov.uk/bank-holidays.json (checked Dec 2026).
 * Religious dates depend on moon sighting and are approximate (±1 day);
 * university term dates are approximate Manchester semesters. Owners can add
 * or correct events on the Forecast page.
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
];
const EID_AL_ADHA = ["2025-06-06", "2026-05-27", "2027-05-16"];
const DIWALI = ["2025-10-20", "2026-11-08", "2027-10-29"];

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

const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const dayDiff = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
export function addDays(d: string, n: number) {
  return new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
}
export const weekday = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7; // Mon = 0

const within = (d: string, [a, b]: [string, string]) => d >= a && d <= b;
const nearest = (d: string, list: string[]) => list.reduce((best, x) => (Math.abs(dayDiff(x, d)) < Math.abs(best) ? dayDiff(x, d) : best), 999);

function lastFridayOfMonth(d: string) {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7);
  const last = new Date(Date.UTC(y, m, 0));
  while (last.getUTCDay() !== 5) last.setUTCDate(last.getUTCDate() - 1);
  return last.toISOString().slice(0, 10);
}

/** Numeric calendar features for one date. */
export function calendarFeatures(d: string) {
  const eidFitr = nearest(d, RAMADAN.map((r) => r[1]));
  const eidAdha = nearest(d, EID_AL_ADHA);
  const diwali = nearest(d, DIWALI);
  const ramadan = RAMADAN.find((r) => d >= r[0] && d < r[1]);
  const doy = dayDiff(`${d.slice(0, 4)}-01-01`, d);
  const md = d.slice(5);
  return {
    dow: weekday(d),
    month: +d.slice(5, 7),
    doySin: Math.sin((2 * Math.PI * doy) / 365.25),
    doyCos: Math.cos((2 * Math.PI * doy) / 365.25),
    bankHoliday: BANK_HOLIDAYS.has(d) ? 1 : 0,
    // Offsets let the model learn the eve, the day and the days after.
    eidFitr: Math.abs(eidFitr) <= 3 ? eidFitr : 9,
    eidAdha: Math.abs(eidAdha) <= 3 ? eidAdha : 9,
    ramadan: ramadan ? 1 : 0,
    ramadanDay: ramadan ? dayDiff(ramadan[0], d) + 1 : 0,
    diwali: Math.abs(diwali) <= 2 ? diwali : 9,
    christmas: md >= "12-24" || md <= "01-01" ? 1 : 0,
    festivePeriod: md >= "12-01" && md <= "12-23" ? 1 : 0,
    term: TERMS.some((t) => within(d, t)) ? 1 : 0,
    payday: d === lastFridayOfMonth(d) || dayDiff(lastFridayOfMonth(d), d) === 1 ? 1 : 0,
  };
}

export type CalendarFeatures = ReturnType<typeof calendarFeatures>;

/** Human-readable events on a date (for labels and explanations). */
export function eventsOn(d: string): string[] {
  const f = calendarFeatures(d);
  const out: string[] = [];
  if (f.bankHoliday) out.push("Bank holiday");
  if (f.eidFitr === 0) out.push("Eid al-Fitr");
  else if (f.eidFitr === -1) out.push("Eid al-Fitr eve");
  else if (f.eidFitr > 0 && f.eidFitr <= 2) out.push(`Eid al-Fitr +${f.eidFitr}`);
  if (f.eidAdha === 0) out.push("Eid al-Adha");
  else if (f.eidAdha > 0 && f.eidAdha <= 2) out.push(`Eid al-Adha +${f.eidAdha}`);
  if (f.ramadan) out.push(`Ramadan (day ${f.ramadanDay})`);
  if (f.diwali === 0) out.push("Diwali");
  if (f.christmas) out.push("Christmas period");
  if (f.payday) out.push("Payday weekend");
  if (!f.term && !f.christmas) out.push("University holidays");
  return out;
}

/** Known calendar events in [from, to] (for prompts and labels). */
export function upcomingEvents(from: string, to: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const name of eventsOn(d)) {
      if (/^(Eid al-Fitr|Eid al-Adha|Diwali|Bank holiday)$/.test(name) || name === "Ramadan (day 1)") out.push({ date: d, name: name === "Ramadan (day 1)" ? "Ramadan starts" : name });
    }
  }
  return out;
}
