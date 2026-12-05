import { createHash } from "crypto";
import {
  ENTITIES,
  type CostRecord,
  type EntityId,
  type MarketingRecord,
  type PurchaseRecord,
  type SaleRecord,
  type ShiftRecord,
} from "./canonical";
import {
  addMinutes,
  isBlank,
  minutesBetween,
  normaliseFrequency,
  parseDate,
  parseDateTime,
  parseDuration,
  parseMoney,
  parseNumber,
  type DateOrder,
} from "./parse";

/**
 * A mapping spec is a declarative, saved rule: the same file always produces
 * the same records. The AI only *suggests* specs; it never runs at import time.
 */
export interface FieldMapping {
  field: string;
  /** Source column. For datetime fields this may be a time-only column... */
  source: string | null;
  /** ...combined with this date column. */
  dateSource?: string | null;
  /** Fixed value used when there is no column (e.g. one location for the whole file). */
  constant?: string | null;
}

export interface MappingSpec {
  entity: EntityId;
  fields: FieldMapping[];
  dateOrder: DateOrder;
  /** Money columns include VAT (UK standard rate assumed unless vatRate is set). */
  amountsIncludeVat: boolean;
  vatRate: number;
  durationUnit: "hours" | "minutes";
  /** Employer on-costs added to wages (NI, pension, holiday accrual). */
  labourOncost: number;
  /** Drop rows identical to an earlier row. Off by default: two identical
   *  items on one receipt are legitimate in many till exports. */
  dropDuplicates?: boolean;
}

export function defaultSpec(entity: EntityId): MappingSpec {
  return {
    entity,
    fields: ENTITIES[entity].fields.map((f) => ({ field: f.key, source: null })),
    dateOrder: "dmy",
    amountsIncludeVat: entity === "sale",
    vatRate: 0.2,
    durationUnit: "hours",
    labourOncost: 0.13,
  };
}

export interface RowError {
  row: number; // 1-based, matching the spreadsheet (header = row 1)
  message: string;
}

export interface ExecuteResult<T> {
  records: T[];
  errors: RowError[];
  skippedDuplicates: number;
  /** Rows identical to an earlier row (kept unless dropDuplicates is on). */
  duplicateRows: number;
}

/** Validates that the spec covers the entity's required fields. Returns problems. */
export function checkRequired(spec: MappingSpec): string[] {
  const def = ENTITIES[spec.entity];
  const mapped = new Set(spec.fields.filter((f) => f.source || f.constant).map((f) => f.field));
  return def.required
    .filter((group) => !group.some((k) => mapped.has(k)))
    .map((group) => `Map ${group.map((k) => `“${def.fields.find((f) => f.key === k)?.label}”`).join(" or ")}`);
}

function anonymise(name: string): string {
  return "staff-" + createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 6);
}

export function execute(
  spec: MappingSpec,
  rows: Record<string, string>[],
  limit?: number,
): ExecuteResult<SaleRecord | ShiftRecord | CostRecord | MarketingRecord | PurchaseRecord> {
  const fm = new Map(spec.fields.map((f) => [f.field, f]));
  const get = (row: Record<string, string>, key: string): string | undefined => {
    const m = fm.get(key);
    if (!m) return undefined;
    if (m.source) return row[m.source];
    if (m.constant) return m.constant;
    return undefined;
  };
  const dt = (row: Record<string, string>, key: string): string | null => {
    const m = fm.get(key);
    if (!m?.source) return null;
    return m.dateSource ? parseDateTime(row[m.source], spec.dateOrder, row[m.dateSource]) : parseDateTime(row[m.source], spec.dateOrder);
  };
  const text = (row: Record<string, string>, key: string) => {
    const v = get(row, key);
    return isBlank(v) ? null : String(v).trim();
  };
  const money = (row: Record<string, string>, key: string) => parseMoney(get(row, key));
  const exVat = (v: number | null) => (v === null ? null : spec.amountsIncludeVat ? v / (1 + spec.vatRate) : v);

  const records: (SaleRecord | ShiftRecord | CostRecord | MarketingRecord | PurchaseRecord)[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  let skippedDuplicates = 0;
  let duplicateRows = 0;
  const max = limit ?? rows.length;

  for (let i = 0; i < rows.length && records.length < max; i++) {
    const row = rows[i];
    const rowNo = i + 2;
    const fail = (message: string) => errors.push({ row: rowNo, message });

    // Identical rows: counted, and dropped only when the owner says so.
    const key = createHash("sha1").update(JSON.stringify(row)).digest("hex");
    if (seen.has(key)) {
      duplicateRows++;
      if (spec.dropDuplicates) {
        skippedDuplicates++;
        continue;
      }
    }
    seen.add(key);

    if (spec.entity === "sale") {
      const occurredAt = dt(row, "occurredAt");
      if (!occurredAt) { fail("Couldn't read the date/time"); continue; }
      const gross = money(row, "gross");
      const netRaw = money(row, "net");
      const vat = money(row, "vat");
      const discount = Math.abs(money(row, "discount") ?? 0);
      // Canonical net = after discounts, excluding VAT.
      // Start from the net column if mapped, otherwise gross minus discount;
      // then remove VAT (the VAT column if there is one, else the VAT rate).
      const base = netRaw ?? (gross !== null ? gross - discount : null);
      if (base === null) { fail("No amount"); continue; }
      const net = !spec.amountsIncludeVat ? base : vat !== null ? base - vat : exVat(base)!;
      const refund = Math.abs(money(row, "refund") ?? 0);
      const qty = parseNumber(get(row, "quantity"));
      records.push({
        occurredAt,
        gross,
        net: round(net),
        vat,
        discount,
        refund,
        item: text(row, "item"),
        category: text(row, "category"),
        quantity: qty,
        orders: parseNumber(get(row, "orders")),
        cost: money(row, "cost"),
        location: text(row, "location"),
        channel: text(row, "channel"),
        promoCode: text(row, "promoCode")?.toUpperCase() ?? null,
        receiptId: text(row, "receiptId"),
      });
    } else if (spec.entity === "shift") {
      const start = dt(row, "start");
      if (!start) { fail("Couldn't read the shift start"); continue; }
      let end = dt(row, "end");
      let hours = parseDuration(get(row, "hours"), spec.durationUnit);
      if (end) {
        let mins = minutesBetween(start, end);
        if (mins < 0) { end = addMinutes(end, 24 * 60); mins += 24 * 60; } // overnight shift
        if (hours === null) hours = mins / 60;
      } else if (hours !== null) {
        end = addMinutes(start, Math.round(hours * 60));
      } else { fail("Need an end time or hours"); continue; }
      if (hours <= 0 || hours > 24) { fail(`Shift length of ${hours.toFixed(1)}h looks wrong`); continue; }
      const rate = money(row, "rate");
      let cost = money(row, "cost");
      if (cost === null && rate !== null) cost = rate * hours * (1 + spec.labourOncost);
      if (cost === null) { fail("Need a pay rate or shift cost"); continue; }
      const person = text(row, "person");
      records.push({
        start,
        end: end!,
        hours: round(hours),
        cost: round(cost),
        rate,
        role: text(row, "role"),
        person: person ? anonymise(person) : null,
        location: text(row, "location"),
      });
    } else if (spec.entity === "cost") {
      const category = text(row, "category");
      const amount = money(row, "amount");
      if (!category) { fail("No category"); continue; }
      if (amount === null) { fail("Couldn't read the amount"); continue; }
      const frequency = normaliseFrequency(get(row, "frequency")) ?? "monthly";
      const monthly = { weekly: (amount * 52) / 12, monthly: amount, quarterly: amount / 3, annual: amount / 12, "one-off": amount / 12 }[frequency];
      records.push({
        category,
        amount,
        frequency,
        monthly: round(monthly),
        date: parseDate(get(row, "date"), spec.dateOrder),
        supplier: text(row, "supplier"),
        location: text(row, "location"),
      });
    } else if (spec.entity === "purchase") {
      const date = parseDate(get(row, "date"), spec.dateOrder);
      if (!date) { fail("Couldn't read the date"); continue; }
      const amount = money(row, "amount");
      if (amount === null) { fail("Couldn't read the amount"); continue; }
      const kindRaw = text(row, "kind") ?? "";
      records.push({
        date,
        amount: Math.abs(amount),
        supplier: text(row, "supplier"),
        item: text(row, "item"),
        category: text(row, "category"),
        quantity: parseNumber(get(row, "quantity")),
        unit: text(row, "unit"),
        kind: /wast|spoil|bin|expired|thrown|damaged/i.test(kindRaw) ? "waste" : "purchase",
        location: text(row, "location"),
      });
    } else {
      const spend = money(row, "spend");
      const channel = text(row, "channel");
      const campaign = text(row, "campaign");
      if (spend === null) { fail("Couldn't read the spend"); continue; }
      if (!channel && !campaign) { fail("No channel or campaign"); continue; }
      records.push({
        channel: channel ?? campaign!,
        campaign: campaign ?? channel!,
        spend,
        startDate: parseDate(get(row, "startDate"), spec.dateOrder),
        endDate: parseDate(get(row, "endDate"), spec.dateOrder),
        promoCode: text(row, "promoCode")?.toUpperCase() ?? null,
        clicks: parseNumber(get(row, "clicks")),
      });
    }
  }
  return { records, errors, skippedDuplicates, duplicateRows };
}

const round = (n: number) => Math.round(n * 100) / 100;
