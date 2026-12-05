import Papa from "papaparse";
import type { EntityId } from "./canonical";
import { isBlank, parseDate, parseMoney, parseTime } from "./parse";

/**
 * Real-world exports are rarely a clean table. Before profiling, every file is
 * turned into "one header row, then one record per row":
 *  - report titles / "Generated on…" lines above the table are skipped,
 *  - two-line headers ("Sales" over "Net | Gross") are merged,
 *  - total, subtotal, repeated-header and footer rows are dropped,
 *  - wide layouts (one column per day or per month) are turned into rows,
 *  - Excel serial dates (45992) become real dates.
 * Every change is reported back as a note so the owner can see what happened.
 */

export interface LayoutResult {
  text: string;
  notes: string[];
  /** Date found in a title such as "Week commencing 3 Nov 2026". */
  anchorDate: string | null;
  /** What the shape says the file probably is (a rota grid, a monthly P&L). */
  hint?: EntityId;
}

const WEEKDAY_NAMES = [
  ["mon", "monday"],
  ["tue", "tues", "tuesday"],
  ["wed", "weds", "wednesday"],
  ["thu", "thur", "thurs", "thursday"],
  ["fri", "friday"],
  ["sat", "saturday"],
  ["sun", "sunday"],
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TOTAL_RE = /^(grand\s*)?(sub[\s-]?)?totals?\b|^sum\b|^overall\b|^all (sites|locations)\b|^net total\b/i;

const cellKind = (v: string): "empty" | "number" | "date" | "text" => {
  if (isBlank(v)) return "empty";
  if (parseMoney(v) !== null) return "number";
  if (/\d/.test(v) && parseDate(v) !== null) return "date";
  if (parseTime(v) !== null && /\d/.test(v)) return "number";
  return "text";
};

const width = (r: string[]) => r.filter((c) => !isBlank(c)).length;
const textShare = (r: string[]) => {
  const filled = r.filter((c) => !isBlank(c));
  return filled.length ? filled.filter((c) => cellKind(c) === "text").length / filled.length : 0;
};

function mode(xs: number[]): number {
  const m = new Map<number, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  let best = 0;
  let n = -1;
  for (const [k, v] of m) if (v > n || (v === n && k > best)) [best, n] = [k, v];
  return best;
}

/** Decodes uploaded bytes: UTF-8 (with or without BOM), UTF-16 (LE/BE), or Windows-1252 (old Excel "£"). */
export function decodeText(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // UTF-16 without BOM: every other byte is zero in ASCII-heavy text.
  const probe = bytes.subarray(0, 400);
  let zeros = 0;
  for (let i = 1; i < probe.length; i += 2) if (probe[i] === 0) zeros++;
  if (probe.length > 20 && zeros > probe.length / 4) return new TextDecoder("utf-16le").decode(bytes);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  if (!utf8.includes("�")) return utf8;
  return new TextDecoder("windows-1252").decode(bytes);
}

/** Excel stores dates as days since 1899-12-30. */
function fromSerial(v: string): string | null {
  if (!/^\d{5}(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  if (n < 30000 || n > 80000) return null;
  const ms = Math.round((n - 25569) * 86400000);
  const iso = new Date(ms).toISOString();
  const frac = n % 1;
  return frac ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
}

function headerDate(h: string, year: number | null): { kind: "date" | "weekday" | "month"; value: string } | null {
  const s = h.trim().toLowerCase();
  if (!s) return null;
  if (/\d/.test(s) && parseDate(h) !== null && !/^\d+(\.\d+)?$/.test(s)) return { kind: "date", value: parseDate(h)! };
  const serial = fromSerial(h.trim());
  if (serial) return { kind: "date", value: serial.slice(0, 10) };
  const wd = WEEKDAY_NAMES.findIndex((names) => names.includes(s.replace(/\.$/, "")));
  if (wd >= 0) return { kind: "weekday", value: String(wd) };
  const m = s.match(/^([a-z]{3,9})[\s\-/']*(\d{2}|\d{4})?$/);
  if (m) {
    const mi = MONTHS.findIndex((x) => m[1].startsWith(x));
    if (mi >= 0 && (m[1].length === 3 || "january february march april may june july august september october november december".includes(m[1]))) {
      const y = m[2] ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : year;
      if (!y) return { kind: "month", value: `????-${String(mi + 1).padStart(2, "0")}-01` };
      return { kind: "month", value: `${y}-${String(mi + 1).padStart(2, "0")}-01` };
    }
  }
  return null;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const RANGE_RE = /^\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*$/i;
const OFF_RE = /^(off|-|–|x|rest|n\/a|na|holiday|hol|al|annual leave|sick|leave|day off|unavailable|closed)$/i;

export function normaliseLayout(raw: string): LayoutResult {
  const notes: string[] = [];
  const text = raw.replace(/^﻿/, "");
  const delimiter = guessDelimiter(text);
  const parsed = Papa.parse<string[]>(text, { header: false, skipEmptyLines: false, delimiter });
  let rows = parsed.data.map((r) => (Array.isArray(r) ? r.map((c) => (c ?? "").toString().trim()) : []));
  // Trim trailing empty columns.
  const lastCol = Math.max(0, ...rows.map((r) => {
    for (let i = r.length - 1; i >= 0; i--) if (!isBlank(r[i])) return i + 1;
    return 0;
  }));
  rows = rows.map((r) => r.slice(0, lastCol));
  const nonEmpty = rows.filter((r) => width(r) > 0);
  if (nonEmpty.length < 2) return { text, notes, anchorDate: null };

  /* ---- find the header row ---- */
  const W = mode(nonEmpty.map(width).filter((w) => w >= 2)) || 1;
  let h = rows.findIndex((r) => width(r) > 0);
  if (W >= 3) {
    for (let i = 0; i < Math.min(rows.length - 1, 60); i++) {
      const r = rows[i];
      if (width(r) < Math.max(2, Math.ceil(W * 0.6)) || textShare(r) < 0.7) continue;
      const next = rows.slice(i + 1).find((x) => width(x) > 0);
      if (!next || width(next) < Math.ceil(W * 0.5)) continue;
      h = i;
      break;
    }
  }
  const preamble = rows.slice(0, h).filter((r) => width(r) > 0).map((r) => r.filter((c) => !isBlank(c)).join(" "));
  if (preamble.length) notes.push(`Skipped ${preamble.length} title line${preamble.length > 1 ? "s" : ""} above the table (“${preamble[0].slice(0, 60)}”).`);

  // Week/period anchor from the title ("Week commencing 03/11/2026", "w/c 3 Nov").
  let anchorDate: string | null = null;
  for (const line of preamble) {
    const m = line.match(/(?:week\s*(?:commencing|beginning|starting|of)|w\/c|w\.c\.|from|period)\s*[:\-]?\s*([0-9]{1,4}[\/\-.][0-9]{1,2}[\/\-.][0-9]{2,4}|\d{1,2}\s+[a-z]{3,9}\s+\d{2,4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4})/i);
    if (m && parseDate(m[1])) {
      anchorDate = parseDate(m[1]);
      break;
    }
  }
  const yearInTitle = preamble.join(" ").match(/\b(20\d{2})\b/);

  /* ---- headers (merge a two-line header) ---- */
  let header = [...rows[h]];
  let bodyStart = h + 1;
  const r1 = rows[h + 1];
  const r2 = rows.slice(h + 2).find((x) => width(x) > 0);
  if (r1 && width(r1) >= Math.ceil(W * 0.5) && textShare(r1) === 1 && r2 && textShare(r2) < 0.8 && header.some((c, i) => isBlank(c) && !isBlank(r1[i] ?? ""))) {
    let carry = "";
    header = header.map((c, i) => {
      if (!isBlank(c)) carry = c;
      const sub = r1[i] ?? "";
      return [isBlank(c) ? carry : c, sub].filter((x) => !isBlank(x)).join(" ").trim();
    });
    bodyStart = h + 2;
    notes.push("Merged a two-line header into one.");
  }
  // Unique, non-empty names.
  const seen = new Map<string, number>();
  header = header.map((c, i) => {
    const base = isBlank(c) ? `Column ${i + 1}` : c.replace(/\s+/g, " ");
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n > 1 ? `${base} ${n}` : base;
  });

  /* ---- body: drop totals, repeated headers, footers ---- */
  const headerKey = rows[h].join("|").toLowerCase();
  let totals = 0;
  let footers = 0;
  let repeats = 0;
  const body: string[][] = [];
  for (const r of rows.slice(bodyStart)) {
    const w = width(r);
    if (!w) continue;
    if (r.join("|").toLowerCase() === headerKey) { repeats++; continue; }
    const firstCells = r.filter((c) => !isBlank(c)).slice(0, 2);
    if (firstCells.some((c) => TOTAL_RE.test(c))) { totals++; continue; }
    if (W >= 3 && w === 1 && textShare(r) === 1) { footers++; continue; }
    body.push(header.map((_, i) => r[i] ?? ""));
  }
  if (totals) notes.push(`Ignored ${totals} total/subtotal row${totals > 1 ? "s" : ""} so nothing is counted twice.`);
  if (repeats) notes.push(`Ignored ${repeats} repeated header row${repeats > 1 ? "s" : ""} (page breaks).`);
  if (footers) notes.push(`Ignored ${footers} note line${footers > 1 ? "s" : ""} under the table.`);

  /* ---- Excel serial dates in date-ish columns ---- */
  header.forEach((name, i) => {
    if (!/date|day|period|week|time|created|posted|start|end/i.test(name)) return;
    let n = 0;
    for (const r of body) {
      const v = fromSerial(r[i]);
      if (v) { r[i] = v; n++; }
    }
    if (n) notes.push(`Converted ${n} Excel date number${n > 1 ? "s" : ""} in “${name}”.`);
  });

  /* ---- decimal commas (European-locale Excel: "1.204,33") ---- */
  const EU = /^-?\(?[£€]?\s?-?\d{1,3}(\.\d{3})*,\d{1,2}\)?$|^-?[£€]?\s?\d+,\d{1,2}$/;
  const UKISH = /^-?\(?[£€]?\s?-?\d{1,3}(,\d{3})*\.\d{1,2}\)?$/;
  let euCols = 0;
  header.forEach((_, i) => {
    const vals = body.map((r) => r[i]).filter((v) => !isBlank(v));
    if (vals.length < 2) return;
    const eu = vals.filter((v) => EU.test(v)).length;
    const uk = vals.filter((v) => UKISH.test(v) || /^-?\d+$/.test(v)).length;
    if (eu / vals.length < 0.6 || eu <= uk - eu) return;
    for (const r of body) if (EU.test(r[i])) r[i] = r[i].replace(/\./g, "").replace(",", ".");
    euCols++;
  });
  if (euCols) notes.push(`Read ${euCols} column${euCols > 1 ? "s" : ""} written with decimal commas (1.234,56).`);

  /* ---- wide → long ---- */
  const year = yearInTitle ? Number(yearInTitle[1]) : anchorDate ? Number(anchorDate.slice(0, 4)) : null;
  const dated = header.map((name) => headerDate(name, year));
  const dateCols = dated.map((d, i) => (d ? i : -1)).filter((i) => i >= 0);
  const idCols = header.map((_, i) => i).filter((i) => !dated[i] && !TOTAL_RE.test(header[i]));
  const totalCols = header.map((n, i) => (TOTAL_RE.test(n) ? i : -1)).filter((i) => i >= 0);
  const minCols = dateCols.some((i) => dated[i]!.kind === "weekday") ? 4 : 3;
  if (dateCols.length >= minCols && idCols.length >= 1 && body.length) {
    const kinds = new Set(dateCols.map((i) => dated[i]!.kind));
    const values = body.flatMap((r) => dateCols.map((i) => r[i])).filter((v) => !isBlank(v) && !OFF_RE.test(v));
    const ranges = values.filter((v) => RANGE_RE.test(v)).length;
    const asShifts = values.length > 0 && ranges / values.length > 0.6;
    const valueName = asShifts ? null : header.some((n) => /hour|hrs/i.test(n)) ? "Hours" : values.every((v) => parseMoney(v) !== null) ? "Amount" : "Value";
    const out: string[][] = [];
    let skippedOff = 0;
    for (const r of body) {
      for (const i of dateCols) {
        const v = r[i];
        if (isBlank(v)) continue;
        if (OFF_RE.test(v)) { skippedOff++; continue; }
        const d = dated[i]!;
        let date = d.value;
        if (d.kind === "weekday") date = anchorDate ? addDays(anchorDate, (Number(d.value) - weekdayIndex(anchorDate) + 7) % 7) : header[i];
        const ids = idCols.map((c) => r[c]);
        if (asShifts) {
          const m = v.match(RANGE_RE);
          if (!m) continue;
          out.push([...ids, date, m[1].replace(".", ":"), m[2].replace(".", ":")]);
        } else out.push([...ids, date, v]);
      }
    }
    const newHeader = [...idCols.map((c) => header[c]), "Date", ...(asShifts ? ["Start", "End"] : [valueName!])];
    const label = kinds.has("weekday") ? "day" : kinds.has("month") ? "month" : "date";
    notes.push(`Turned ${dateCols.length} ${label} columns into rows (${out.length} records)${totalCols.length ? "; ignored the total column" : ""}.`);
    if (kinds.has("weekday") && !anchorDate) notes.push("The day columns have no dates. Add a title such as “Week commencing 03/11/2026” above the table, or pick the dates when checking.");
    if (kinds.has("month") && !year) notes.push("The month columns have no year; please check the dates.");
    if (skippedOff) notes.push(`Skipped ${skippedOff} days off / leave cells.`);
    // Accounts by month (a P&L or budget) read as bank/accounts lines; a grid of shift times is a rota.
    const hint: EntityId | undefined = asShifts ? "shift" : kinds.has("month") && valueName === "Amount" ? "ledger" : undefined;
    return { text: Papa.unparse([newHeader, ...out]), notes, anchorDate, hint };
  }

  if (!notes.length && h === 0 && delimiter === ",") return { text, notes, anchorDate };
  return { text: Papa.unparse([header, ...body]), notes, anchorDate };
}

/**
 * The delimiter that splits the most lines into the same number of fields.
 * Quoted text is ignored, so "£1,912.40" in a comma file and "2.104,50" in a
 * semicolon file don't fool it.
 */
export function guessDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 80).map((l) => l.replace(/"[^"]*"/g, ""));
  let best = ",";
  let bestScore = -1;
  for (const d of [",", ";", "\t", "|"]) {
    const counts = lines.map((l) => l.split(d).length - 1).filter((c) => c > 0);
    if (!counts.length) continue;
    const m = mode(counts);
    const score = counts.filter((c) => c === m).length * 10 + m;
    if (score > bestScore) [best, bestScore] = [d, score];
  }
  return best;
}

function weekdayIndex(date: string) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}
