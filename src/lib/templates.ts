import type { EntityId } from "./canonical";
import { defaultSpec, type MappingSpec } from "./mapping";

/**
 * A template = a header fingerprint + a saved mapping spec. When a new file's
 * headers match a template, the mapping is applied without asking the AI.
 * Built-in templates are modelled on typical exports from common UK tools;
 * they should be checked against real exports before relying on them.
 */
export interface Template {
  id: string;
  name: string;
  source: string;
  builtIn: boolean;
  entity: EntityId;
  headers: string[]; // normalised
  spec: MappingSpec;
  createdAt?: string;
}

export const normHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function spec(entity: EntityId, map: Record<string, string | [string, string]>, extra: Partial<MappingSpec> = {}): MappingSpec {
  const s = defaultSpec(entity);
  s.fields = s.fields.map((f) => {
    const m = map[f.field];
    if (!m) return f;
    return Array.isArray(m) ? { field: f.field, source: m[0], dateSource: m[1] } : { field: f.field, source: m };
  });
  return { ...s, ...extra };
}

function tpl(id: string, name: string, source: string, entity: EntityId, headers: string[], s: MappingSpec): Template {
  return { id, name, source, builtIn: true, entity, headers: headers.map(normHeader), spec: s };
}

export const BUILT_IN_TEMPLATES: Template[] = [
  tpl(
    "square-item-sales",
    "Square – Item sales export",
    "Square",
    "sale",
    ["Date", "Time", "Time Zone", "Category", "Item", "Qty", "Price Point Name", "SKU", "Modifiers Applied", "Gross Sales", "Discounts", "Discount Name", "Net Sales", "Tax", "Transaction ID", "Payment ID", "Device Name", "Location", "Dining Option", "Channel"],
    spec("sale", {
      occurredAt: ["Time", "Date"],
      gross: "Gross Sales",
      discount: "Discounts",
      net: "Net Sales",
      vat: "Tax",
      item: "Item",
      category: "Category",
      quantity: "Qty",
      location: "Location",
      channel: "Dining Option",
      promoCode: "Discount Name",
      receiptId: "Transaction ID",
    }, { amountsIncludeVat: true }),
  ),
  tpl(
    "deputy-timesheets",
    "Deputy – Timesheet export",
    "Deputy",
    "shift",
    ["Employee", "Location", "Area", "Date", "Start Time", "End Time", "Meal Break", "Total Time", "Base Rate", "Total Cost", "Status"],
    spec("shift", {
      start: ["Start Time", "Date"],
      end: ["End Time", "Date"],
      hours: "Total Time",
      rate: "Base Rate",
      cost: "Total Cost",
      role: "Area",
      person: "Employee",
      location: "Location",
    }, { amountsIncludeVat: false }),
  ),
];

/** Same column names (any order, ignoring case/punctuation) — the condition for importing without review. */
export function sameColumns(a: string[], b: string[]): boolean {
  const A = new Set(a.map(normHeader));
  const B = new Set(b.map(normHeader));
  return A.size === B.size && [...A].every((x) => B.has(x));
}

export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  const union = new Set([...A, ...B]).size;
  return union ? inter / union : 0;
}

/** Best template whose fingerprint matches (≥ 0.8 overlap) and whose mapped columns all exist. */
export function matchTemplate(headers: string[], templates: Template[]): { template: Template; score: number } | null {
  const norm = headers.map(normHeader);
  const present = new Set(headers);
  let best: { template: Template; score: number } | null = null;
  for (const t of templates) {
    const score = jaccard(norm, t.headers);
    if (score < 0.8) continue;
    const cols = t.spec.fields.flatMap((f) => [f.source, f.dateSource]).filter(Boolean) as string[];
    if (!cols.every((c) => present.has(c))) continue;
    if (!best || score > best.score) best = { template: t, score };
  }
  return best;
}
