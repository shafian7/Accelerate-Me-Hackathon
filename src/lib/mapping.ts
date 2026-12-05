import { createHash } from "crypto";
import { ENTITIES, type AnyRecord, type BookingStatus, type EntityId, type PayoutKind } from "./canonical";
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
  /** Shifts: a planned rota or hours actually worked (timesheets). */
  shiftKind?: "actual" | "planned";
  /** Bank/accounts: which sign means money out in a single amount column. */
  ledgerSign?: "negative-out" | "positive-out";
}

export function defaultSpec(entity: EntityId): MappingSpec {
  return {
    entity,
    fields: ENTITIES[entity].fields.map((f) => ({ field: f.key, source: null })),
    dateOrder: "dmy",
    // Till amounts and menu prices are normally VAT-inclusive; costs and statements are not.
    amountsIncludeVat: entity === "sale" || entity === "recipe",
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

export function anonymise(name: string): string {
  return "staff-" + createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 6);
}

export function execute(
  spec: MappingSpec,
  rows: Record<string, string>[],
  limit?: number,
): ExecuteResult<AnyRecord> {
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

  const records: AnyRecord[] = [];
  const date = (row: Record<string, string>, key: string) => parseDate(get(row, key), spec.dateOrder);
  const num = (row: Record<string, string>, key: string) => parseNumber(get(row, key));
  const abs = (v: number | null) => (v === null ? null : Math.abs(v));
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
      // When a till export has gross, VAT and net columns and net = gross − VAT, the net column is already ex VAT.
      const netIsExVat = netRaw !== null && gross !== null && vat !== null && Math.abs(gross - discount - vat - netRaw) <= Math.max(0.02, Math.abs(gross) * 0.01);
      const net = !spec.amountsIncludeVat || netIsExVat ? base : vat !== null ? base - vat : exVat(base)!;
      const refund = Math.abs(money(row, "refund") ?? 0);
      const qty = parseNumber(get(row, "quantity"));
      const server = text(row, "server");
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
        covers: num(row, "covers"),
        tip: abs(money(row, "tip")),
        serviceCharge: abs(money(row, "serviceCharge")),
        paymentMethod: text(row, "paymentMethod"),
        table: text(row, "table"),
        server: server ? anonymise(server) : null,
        void: abs(money(row, "void")),
        comp: abs(money(row, "comp")),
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
      // Plain numbers in a break column are minutes ("30"); "0:30" reads the same.
      const breakHours = parseDuration(get(row, "breakMinutes"), "minutes");
      const breakMins = breakHours === null ? null : Math.round(breakHours * 60);
      if (end && breakMins && !fm.get("hours")?.source) hours = Math.max(0, hours - breakMins / 60);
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
        breakMinutes: breakMins,
        contract: text(row, "contract"),
        ...(spec.shiftKind === "planned" ? { planned: true } : {}),
      });
    } else if (spec.entity === "cost") {
      const category = text(row, "category");
      if (!category) { fail("No category"); continue; }
      // "1.75%" = a cost that scales with sales (card fees, turnover rent, franchise royalty).
      const rawAmount = String(get(row, "amount") ?? "").trim();
      const pct = rawAmount.match(/^(\d+(?:\.\d+)?)\s*%$/);
      const amount = pct ? 0 : money(row, "amount");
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
        ...(pct ? { pctOfSales: Number(pct[1]) / 100 } : {}),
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
    } else if (spec.entity === "recipe") {
      const item = text(row, "item");
      if (!item) { fail("No dish name"); continue; }
      const ingredient = text(row, "ingredient");
      const cost = money(row, ingredient ? "ingredientCost" : "cost") ?? money(row, "cost") ?? money(row, "ingredientCost");
      if (cost === null) { fail("Couldn't read the cost"); continue; }
      const price = money(row, "price");
      records.push({
        item,
        category: text(row, "category"),
        price: price === null ? null : round(spec.amountsIncludeVat ? price / (1 + spec.vatRate) : price),
        cost: round(Math.abs(cost)),
        ingredient,
        quantity: num(row, "quantity"),
        unit: text(row, "unit"),
      });
    } else if (spec.entity === "stockcount") {
      const d = date(row, "date");
      if (!d) { fail("Couldn't read the count date"); continue; }
      const qty = num(row, "quantity");
      const unitCost = money(row, "unitCost");
      const value = money(row, "value") ?? (qty !== null && unitCost !== null ? qty * unitCost : null);
      if (value === null) { fail("Need a stock value, or quantity × unit cost"); continue; }
      records.push({ date: d, item: text(row, "item"), category: text(row, "category"), quantity: qty, unitCost, value: round(value), location: text(row, "location") });
    } else if (spec.entity === "booking") {
      const at = dt(row, "at");
      if (!at) { fail("Couldn't read the booking date/time"); continue; }
      const covers = num(row, "covers");
      if (covers === null || covers <= 0 || covers > 500) { fail("Couldn't read the number of guests"); continue; }
      records.push({
        at,
        covers,
        status: bookingStatus(text(row, "status")),
        source: text(row, "source"),
        deposit: abs(money(row, "deposit")),
        fee: abs(money(row, "fee")),
        location: text(row, "location"),
      });
    } else if (spec.entity === "payout") {
      const d = date(row, "date");
      if (!d) { fail("Couldn't read the date"); continue; }
      const gross = abs(money(row, "gross"));
      const net = money(row, "net");
      const commission = abs(money(row, "commission"));
      const feeCol = abs(money(row, "fees"));
      const adjustments = abs(money(row, "adjustments")) ?? 0;
      let fees = (commission ?? 0) + (feeCol ?? 0);
      if (commission === null && feeCol === null) {
        if (gross === null || net === null) { fail("Need the fees, or both gross and net"); continue; }
        fees = Math.max(0, gross - net - adjustments);
      }
      if (gross === null && net === null) { fail("No amount"); continue; }
      const provider = text(row, "provider");
      records.push({
        date: d,
        provider,
        kind: payoutKind(provider, commission !== null),
        gross,
        fees: round(fees),
        adjustments: round(adjustments),
        net,
        orders: num(row, "orders"),
        location: text(row, "location"),
      });
    } else if (spec.entity === "payroll") {
      const periodEnd = date(row, "periodEnd");
      if (!periodEnd) { fail("Couldn't read the pay date"); continue; }
      const gross = money(row, "gross");
      if (gross === null) { fail("Couldn't read gross pay"); continue; }
      const person = text(row, "person");
      records.push({
        periodStart: date(row, "periodStart"),
        periodEnd,
        person: person ? anonymise(person) : null,
        role: text(row, "role"),
        gross,
        employerNi: abs(money(row, "employerNi")),
        pension: abs(money(row, "pension")),
        holidayPay: abs(money(row, "holidayPay")),
        hours: parseDuration(get(row, "hours"), spec.durationUnit),
        location: text(row, "location"),
      });
    } else if (spec.entity === "cashup") {
      const d = date(row, "date");
      if (!d) { fail("Couldn't read the date"); continue; }
      const expected = money(row, "expected");
      const counted = money(row, "counted");
      const variance = money(row, "variance") ?? (expected !== null && counted !== null ? counted - expected : null);
      if (variance === null) { fail("Need over/short, or both cash expected and counted"); continue; }
      records.push({ date: d, expected, counted, variance: round(variance), card: money(row, "card"), pettyCash: abs(money(row, "pettyCash")), location: text(row, "location") });
    } else if (spec.entity === "ledger") {
      const d = date(row, "date");
      if (!d) { fail("Couldn't read the date"); continue; }
      const out = abs(money(row, "paidOut"));
      const inn = abs(money(row, "paidIn"));
      let amount: number | null;
      if (out !== null || inn !== null) amount = (out ?? 0) - (inn ?? 0);
      else {
        const raw = money(row, "amount");
        amount = raw === null ? null : spec.ledgerSign === "positive-out" ? raw : -raw;
      }
      if (amount === null) { fail("Couldn't read the amount"); continue; }
      if (amount === 0) continue;
      const description = text(row, "description") ?? text(row, "contact") ?? text(row, "account");
      if (!description) { fail("No description"); continue; }
      records.push({ date: d, description, contact: text(row, "contact"), account: text(row, "account"), amount: round(amount), location: text(row, "location") });
    } else if (spec.entity === "review") {
      const d = date(row, "date");
      if (!d) { fail("Couldn't read the date"); continue; }
      let rating = num(row, "rating") ?? starsIn(get(row, "rating"));
      if (rating === null || rating < 0) { fail("Couldn't read the rating"); continue; }
      if (rating > 10) rating = rating / 20; // percentage
      else if (rating > 5) rating = rating / 2; // out of 10
      const body = text(row, "text");
      records.push({ date: d, rating: round(rating), platform: text(row, "platform"), text: body ? body.slice(0, 400) : null });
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

const DELIVERY = /deliveroo|uber\s*eats|just\s*eat|foodhub|menulog|delivery|doordash|beelivery|gopuff/i;
const CARD = /stripe|sumup|dojo|square|zettle|izettle|worldpay|barclaycard|elavon|adyen|paypal|teya|takepayments|lloyds cardnet|cardnet|global payments|evo|paymentsense|clover|card|amex|visa|mastercard/i;
const BOOKING = /opentable|resdiary|sevenrooms|resy|designmynight|quandoo|tablein|collins|tock/i;

export function payoutKind(provider: string | null, hasCommission: boolean): PayoutKind {
  const p = provider ?? "";
  if (DELIVERY.test(p)) return "delivery";
  if (BOOKING.test(p)) return "booking";
  if (CARD.test(p)) return "card";
  return hasCommission ? "delivery" : provider ? "other" : "card";
}

export function bookingStatus(raw: string | null): BookingStatus {
  const s = (raw ?? "").toLowerCase();
  if (/no.?show|noshow|did ?n.?t (show|arrive)|not arrived|dna/.test(s)) return "no-show";
  if (/cancel|declined|rejected/.test(s)) return "cancelled";
  if (/walk/.test(s)) return "walk-in";
  if (/seat|complete|finish|arrived|paid|left|visited|done|checked|closed|attended/.test(s)) return "seated";
  return "booked";
}

/** "★★★★☆" or "4 stars" → 4. */
function starsIn(raw: unknown): number | null {
  const s = String(raw ?? "");
  const stars = (s.match(/★/g) ?? []).length;
  if (stars) return stars;
  const m = s.match(/(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+)|stars?)/i);
  if (!m) return null;
  return m[2] ? (Number(m[1]) / Number(m[2])) * 5 : Number(m[1]);
}
