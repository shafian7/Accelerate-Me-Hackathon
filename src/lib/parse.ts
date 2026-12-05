/**
 * Deterministic value parsers. These never guess silently: they return null
 * when a value can't be read, and the executor reports it as a row error.
 */

export type DateOrder = "dmy" | "mdy" | "ymd";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

function monthOf(name: string): number | undefined {
  const s = name.toLowerCase();
  return MONTHS[s.slice(0, 4)] ?? MONTHS[s.slice(0, 3)];
}

export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || String(v).trim() === "" || /^(n\/?a|null|none|-|—)$/i.test(String(v).trim());
}

/** "£1,234.50", "1234.5", "(12.00)", "-£3", "12.00 GBP" → number */
export function parseMoney(raw: unknown): number | null {
  if (isBlank(raw)) return null;
  let s = String(raw).trim();
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[£$€]|gbp|usd|eur/gi, "").replace(/[,\s]/g, "");
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

export function parseNumber(raw: unknown): number | null {
  if (isBlank(raw)) return null;
  const s = String(raw).trim().replace(/,/g, "");
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : null;
}

/** Hours from "7.5", "7:30", "7h 30m", "450" (minutes when unit = minutes). */
export function parseDuration(raw: unknown, unit: "hours" | "minutes" = "hours"): number | null {
  if (isBlank(raw)) return null;
  const s = String(raw).trim().toLowerCase();
  let m = s.match(/^(\d+):(\d{2})$/);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = s.match(/^(\d+(?:\.\d+)?)\s*h(?:rs?|ours?)?\s*(?:(\d+)\s*m(?:in)?s?)?$/);
  if (m) return Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0);
  m = s.match(/^(\d+)\s*m(?:in)?s?$/);
  if (m) return Number(m[1]) / 60;
  const n = parseNumber(s);
  if (n === null) return null;
  return unit === "minutes" ? n / 60 : n;
}

function validDate(y: number, mo: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** Date part only → "YYYY-MM-DD". Accepts numeric dates and month names. */
export function parseDate(raw: unknown, order: DateOrder = "dmy"): string | null {
  if (isBlank(raw)) return null;
  const s = String(raw).trim();

  // ISO first: 2026-11-07, 2026-11-07T09:30:00Z, 2026/11/07
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));

  // Month names: "7 Nov 2026", "Nov 7, 2026", "Sat 7 November 2026"
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{2,4})/i);
  if (m && monthOf(m[2])) return validDate(Number(m[3]), monthOf(m[2])!, Number(m[1]));
  m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})/i);
  if (m && monthOf(m[1])) return validDate(Number(m[3]), monthOf(m[1])!, Number(m[2]));

  // Numeric: 07/11/2026, 7-11-26, 11.07.2026
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    return order === "mdy" ? validDate(y, a, b) : validDate(y, b, a);
  }
  return null;
}

/** Time part → "HH:mm". Accepts "14:05", "2:05 PM", "2pm", "14.05", "1405", and times inside datetimes. */
export function parseTime(raw: unknown): string | null {
  if (isBlank(raw)) return null;
  const s = String(raw).trim().toLowerCase();
  let m = s.match(/(\d{1,2})[:.](\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?/);
  if (!m) {
    m = s.match(/^(\d{1,2})\s*(am|pm)$/);
    if (m) m = [m[0], m[1], "00", m[2]] as unknown as RegExpMatchArray;
  }
  if (!m) {
    const compact = s.match(/^(\d{2})(\d{2})$/);
    if (compact) m = [compact[0], compact[1], compact[2], undefined] as unknown as RegExpMatchArray;
  }
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ampm = m[3];
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** True when the string contains a clock time (so a "date" column also carries the time). */
export function hasTime(raw: unknown): boolean {
  if (isBlank(raw)) return false;
  return /\d{1,2}[:.]\d{2}/.test(String(raw).replace(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/, "").replace(/^\d{1,2}[./]\d{1,2}[./]\d{2,4}/, "")) || /T\d{2}:\d{2}/.test(String(raw));
}

export function parseDateTime(
  raw: unknown,
  order: DateOrder,
  dateRaw?: unknown,
): string | null {
  // Main column is a full datetime
  if (dateRaw === undefined) {
    const d = parseDate(raw, order);
    if (!d) return null;
    const t = hasTime(raw) ? parseTime(String(raw).replace(/^[^\sT]+[\sT]/, "")) ?? parseTime(raw) : "00:00";
    return t ? `${d}T${t}` : null;
  }
  // Separate date column + time column
  const d = parseDate(dateRaw, order);
  const t = parseTime(raw);
  if (!d || !t) return null;
  return `${d}T${t}`;
}

export function addMinutes(local: string, minutes: number): string {
  const [d, t] = local.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, da, h, mi) + minutes * 60000);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`;
}

export function minutesBetween(a: string, b: string): number {
  const toMs = (x: string) => {
    const [d, t] = x.split("T");
    const [y, mo, da] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return Date.UTC(y, mo - 1, da, h, mi);
  };
  return (toMs(b) - toMs(a)) / 60000;
}

/** Looks at sample values to decide day/month order. */
export function detectDateOrder(samples: string[]): { order: DateOrder; ambiguous: boolean } {
  let dmy = 0;
  let mdy = 0;
  let ymd = 0;
  for (const s of samples) {
    const t = s.trim();
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(t)) {
      ymd++;
      continue;
    }
    const m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    if (Number(m[1]) > 12) dmy++;
    else if (Number(m[2]) > 12) mdy++;
  }
  if (ymd > 0 && dmy === 0 && mdy === 0) return { order: "ymd", ambiguous: false };
  if (mdy > dmy) return { order: "mdy", ambiguous: false };
  if (dmy > 0) return { order: "dmy", ambiguous: false };
  return { order: "dmy", ambiguous: true }; // UK default
}

export function normaliseFrequency(raw: unknown): "weekly" | "monthly" | "quarterly" | "annual" | "one-off" | null {
  if (isBlank(raw)) return null;
  const s = String(raw).toLowerCase();
  if (/week|wk|pw/.test(s)) return "weekly";
  if (/quarter|qtr|3 ?month/.test(s)) return "quarterly";
  if (/ann|year|yr|pa\b/.test(s)) return "annual";
  if (/one|once|single|ad ?hoc/.test(s)) return "one-off";
  if (/month|mth|pcm|pm\b/.test(s)) return "monthly";
  return null;
}
