import { BANK_HOLIDAYS, type CalendarContext } from "./calendar";
import { DEFAULT_VENUE, type Nation, type VenueProfile } from "./venue";

/**
 * Public data for the venue's own patch: its location (postcodes.io), its nation's bank
 * holidays (gov.uk) and UK price inflation (ONS). All free and keyless. Only the venue's
 * postcode is ever sent out; results are cached in memory and every call has a fallback.
 */

const memo = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  memo.set(key, { at: Date.now(), value });
  return value;
}
const DAY = 86_400_000;

/* ---------------- location ---------------- */

const NATIONS: Record<string, Nation> = { England: "england", Wales: "wales", Scotland: "scotland", "Northern Ireland": "northern-ireland" };

export const normalisePostcode = (pc: string) => pc.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.+)(\d[A-Z]{2})$/, "$1 $2");
export const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/;

/** Postcode → coordinates, nation and council (postcodes.io, Open Government Licence data). */
export async function lookupPostcode(postcode: string): Promise<{ postcode: string; lat: number; lon: number; nation: Nation; district: string | null } | null> {
  const pc = normalisePostcode(postcode);
  if (!POSTCODE_RE.test(pc)) return null;
  try {
    return await cached(`pc:${pc}`, 30 * DAY, async () => {
      const r = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return null;
      const j = (await r.json()) as { result?: { postcode: string; latitude: number; longitude: number; country: string; admin_district: string | null } };
      const res = j.result;
      if (!res || res.latitude == null) return null;
      return { postcode: res.postcode, lat: res.latitude, lon: res.longitude, nation: NATIONS[res.country] ?? "england", district: res.admin_district };
    });
  } catch {
    return null;
  }
}

/* ---------------- bank holidays ---------------- */

const DIVISION: Record<Nation, string> = { england: "england-and-wales", wales: "england-and-wales", scotland: "scotland", "northern-ireland": "northern-ireland" };

/** The nation's bank holidays from gov.uk; England & Wales built-in list if gov.uk can't be reached. */
export async function bankHolidaysFor(nation: Nation): Promise<{ dates: Set<string>; live: boolean }> {
  try {
    const all = await cached("bank-holidays", 7 * DAY, async () => {
      const r = await fetch("https://www.gov.uk/bank-holidays.json", { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`gov.uk ${r.status}`);
      return (await r.json()) as Record<string, { events: { date: string; title: string }[] }>;
    });
    const events = all[DIVISION[nation]]?.events ?? [];
    if (!events.length) throw new Error("no events");
    return { dates: new Set(events.map((e) => e.date)), live: true };
  } catch {
    return { dates: BANK_HOLIDAYS, live: false };
  }
}

/** Everything the forecast's calendar needs for this venue. */
export async function calendarFor(venue: VenueProfile | undefined): Promise<Partial<CalendarContext>> {
  const nation = venue?.nation ?? DEFAULT_VENUE.nation;
  const { dates } = await bankHolidaysFor(nation);
  const manchester = !venue?.lat || (Math.abs((venue.lat ?? 0) - DEFAULT_VENUE.lat) < 0.15 && Math.abs((venue.lon ?? 0) - DEFAULT_VENUE.lon) < 0.2);
  return { nation, bankHolidays: dates, lat: venue?.lat ?? DEFAULT_VENUE.lat, studentArea: venue?.studentArea ?? manchester };
}

export function locationOf(venue: VenueProfile | undefined) {
  return venue?.lat != null && venue?.lon != null ? { lat: venue.lat, lon: venue.lon } : { lat: DEFAULT_VENUE.lat, lon: DEFAULT_VENUE.lon };
}

/* ---------------- inflation (ONS) ---------------- */

export interface InflationSeries {
  id: string;
  label: string;
  /** Latest annual rate, e.g. 0.009 for 0.9%. */
  latest: number;
  month: string;
  /** Last 13 months, oldest first. */
  history: { month: string; rate: number }[];
  url: string;
}

const SERIES = [
  { id: "d7g8", label: "Food & non-alcoholic drink prices (CPI)" },
  { id: "d7ja", label: "Restaurant & café prices (CPI)" },
];

/** Latest UK inflation for food (what you pay) and for eating out (what rivals charge). */
export async function inflation(): Promise<InflationSeries[]> {
  const out: InflationSeries[] = [];
  for (const s of SERIES) {
    try {
      const v = await cached(`ons:${s.id}`, 3 * DAY, async () => {
        const url = `https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/${s.id}/mm23/data`;
        const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`ONS ${r.status}`);
        const j = (await r.json()) as { months: { date: string; value: string }[] };
        const months = j.months.filter((m) => m.value !== "").slice(-13);
        const last = months[months.length - 1];
        return { id: s.id, label: s.label, latest: Number(last.value) / 100, month: last.date, history: months.map((m) => ({ month: m.date, rate: Number(m.value) / 100 })), url: `https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/${s.id}/mm23` };
      });
      out.push(v);
    } catch {
      /* the advice simply doesn't mention inflation when ONS can't be reached */
    }
  }
  return out;
}
