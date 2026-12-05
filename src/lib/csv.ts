import Papa from "papaparse";
import { detectDateOrder, hasTime, isBlank, parseDate, parseDuration, parseMoney, parseNumber, parseTime, type DateOrder } from "./parse";

export type ColumnKind = "datetime" | "date" | "time" | "money" | "number" | "duration" | "text" | "empty";

export interface ColumnProfile {
  name: string;
  kind: ColumnKind;
  samples: string[];
  filled: number; // share of rows with a value, 0..1
  distinct: number;
}

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  profiles: ColumnProfile[];
  dateOrder: DateOrder;
  dateOrderAmbiguous: boolean;
}

/** Parses CSV text (any common delimiter, BOM, quoted fields) and profiles each column. */
export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^﻿/, "");
  const result = Papa.parse<Record<string, string>>(clean, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h, i) => h.trim() || `Column ${i + 1}`,
  });
  const headers = (result.meta.fields ?? []).filter(Boolean);
  const rows = result.data.filter((r) => Object.values(r).some((v) => !isBlank(v)));

  const allDateSamples: string[] = [];
  const profiles = headers.map((name) => {
    const values = rows.map((r) => (r[name] ?? "").toString().trim()).filter((v) => !isBlank(v));
    const sample = values.slice(0, 200);
    const kind = inferKind(name, sample);
    if (kind === "date" || kind === "datetime") allDateSamples.push(...sample.slice(0, 100));
    return {
      name,
      kind,
      samples: [...new Set(values)].slice(0, 5),
      filled: rows.length ? values.length / rows.length : 0,
      distinct: new Set(values).size,
    };
  });

  const { order, ambiguous } = detectDateOrder(allDateSamples);
  return { headers, rows, profiles, dateOrder: order, dateOrderAmbiguous: allDateSamples.length > 0 && ambiguous };
}

function share(values: string[], test: (v: string) => boolean) {
  if (!values.length) return 0;
  return values.filter(test).length / values.length;
}

function inferKind(name: string, values: string[]): ColumnKind {
  if (!values.length) return "empty";
  const n = name.toLowerCase();
  const dateLike = share(values, (v) => parseDate(v) !== null && /\d/.test(v) && !/^\d+(\.\d+)?$/.test(v));
  if (dateLike > 0.8) return share(values, hasTime) > 0.8 ? "datetime" : "date";
  // "9.50" is usually a price, not 09:50 — only treat dotted values as times when the header says so.
  const timeHeader = /time|start|end|clock|finish|slot|\bin\b|\bout\b|from|until/.test(n);
  const looksTime = (v: string) => /^\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?$/i.test(v) || /^\d{1,2}\s*(am|pm)$/i.test(v) || (timeHeader && /^\d{1,2}\.\d{2}\s*(am|pm)?$/i.test(v));
  if (share(values, looksTime) > 0.8) {
    // "7:30" could be a duration; let the header decide
    if (/hours|hrs|duration|length|total time|worked/.test(n) && share(values, (v) => parseDuration(v) !== null) > 0.8) return "duration";
    return share(values, (v) => parseTime(v) !== null) > 0.8 ? "time" : "text";
  }
  if (share(values, (v) => /[£$€]/.test(v) || /^\(?-?\d{1,3}(,\d{3})*\.\d{2}\)?$/.test(v)) > 0.6 && share(values, (v) => parseMoney(v) !== null) > 0.9) return "money";
  if (share(values, (v) => parseNumber(v) !== null) > 0.9) {
    if (/hours|hrs|duration|total time/.test(n)) return "duration";
    if (/price|cost|amount|total|sales|spend|net|gross|vat|tax|discount|refund|rate|pay|£/.test(n)) return "money";
    return "number";
  }
  return "text";
}
