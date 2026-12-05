import { promises as fs } from "fs";
import path from "path";

/**
 * Daily weather for the venue from Open-Meteo (free, no key). Only the venue's
 * coordinates are sent. History comes from the archive API, recent days and
 * the next 16 days from the forecast API. Cached in data/weather.json.
 */

export interface DayWeather {
  tempMax: number;
  rainMm: number;
}

export const MANCHESTER = { lat: 53.48, lon: -2.24 };
const DIR = process.env.DATA_DIR ? path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR) : path.join(process.cwd(), "data");
/** One cache per location (rounded to ~1 km), so two venues never share weather. */
const fileFor = (loc: { lat: number; lon: number }) => {
  const same = Math.abs(loc.lat - MANCHESTER.lat) < 0.01 && Math.abs(loc.lon - MANCHESTER.lon) < 0.01;
  return path.join(DIR, same ? "weather.json" : `weather-${loc.lat.toFixed(2)}_${loc.lon.toFixed(2)}.json`);
};

type Cache = Record<string, DayWeather>;

async function readCache(file: string): Promise<Cache> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return {};
  }
}

async function fetchDaily(url: string): Promise<Cache> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Weather API ${res.status}`);
  const j = (await res.json()) as { daily?: { time: string[]; temperature_2m_max: (number | null)[]; precipitation_sum: (number | null)[] } };
  const out: Cache = {};
  j.daily?.time.forEach((t, i) => {
    const temp = j.daily!.temperature_2m_max[i];
    const rain = j.daily!.precipitation_sum[i];
    if (temp !== null && rain !== null) out[t] = { tempMax: temp, rainMm: rain };
  });
  return out;
}

/** Returns weather for every date in [from, to] that the APIs can supply. Never throws. */
export async function getWeather(from: string, to: string, loc: { lat: number; lon: number } = MANCHESTER): Promise<{ data: Cache; note: string | null }> {
  const file = fileFor(loc);
  const cache = await readCache(file);
  const q = `latitude=${loc.lat}&longitude=${loc.lon}&daily=temperature_2m_max,precipitation_sum&timezone=Europe%2FLondon`;
  const missing = (a: string, b: string) => {
    for (let d = new Date(a); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) if (!cache[d.toISOString().slice(0, 10)]) return true;
    return false;
  };
  let note: string | null = null;
  try {
    const archiveEnd = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    if (from <= archiveEnd && missing(from, to < archiveEnd ? to : archiveEnd)) {
      Object.assign(cache, await fetchDaily(`https://archive-api.open-meteo.com/v1/archive?${q}&start_date=${from}&end_date=${to < archiveEnd ? to : archiveEnd}`));
    }
    if (to > archiveEnd && missing(archiveEnd > from ? archiveEnd : from, to)) {
      Object.assign(cache, await fetchDaily(`https://api.open-meteo.com/v1/forecast?${q}&past_days=10&forecast_days=16`));
    }
  } catch (e) {
    note = `Weather unavailable (${e instanceof Error ? e.message : "error"}) — forecasting without it.`;
  }
  // Caching is a nicety: on read-only hosting the write fails quietly and the fetched data is still used.
  await fs
    .mkdir(DIR, { recursive: true })
    .then(() => fs.writeFile(file, JSON.stringify(cache)))
    .catch(() => {});
  const data: Cache = {};
  for (const [d, w] of Object.entries(cache)) if (d >= from && d <= to) data[d] = w;
  return { data, note };
}
