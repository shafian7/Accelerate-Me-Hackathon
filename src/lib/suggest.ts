import { ENTITIES, ENTITY_IDS, type EntityId, type FieldDef } from "./canonical";
import type { ColumnKind, ColumnProfile, ParsedCsv } from "./csv";
import { checkRequired, defaultSpec, type FieldMapping, type MappingSpec } from "./mapping";
import { parseMoney, parseNumber } from "./parse";
import { normHeader } from "./templates";

export interface FieldSuggestion extends FieldMapping {
  confidence: number; // 0..1
  reason: string;
}

export interface Suggestion {
  entity: EntityId;
  spec: MappingSpec;
  fields: FieldSuggestion[];
  /** How well this entity fits the file, 0..1 */
  fit: number;
  method: "template" | "ai" | "rules";
  templateId?: string;
  templateName?: string;
  notes: string[];
}

const COMPATIBLE: Record<FieldDef["type"], ColumnKind[]> = {
  datetime: ["datetime", "date", "time"],
  date: ["date", "datetime"],
  money: ["money", "number"],
  number: ["number", "money"],
  duration: ["duration", "number", "time"],
  text: ["text", "number"],
};

function nameScore(header: string, field: FieldDef): { score: number; via: string } {
  const h = normHeader(header);
  const tokens = new Set(h.split(" "));
  let best = { score: 0, via: "" };
  for (const syn of [field.key.toLowerCase(), field.label.toLowerCase(), ...field.synonyms]) {
    const s = normHeader(syn);
    let score = 0;
    if (h === s) score = 1;
    else if (h.includes(s) && s.length >= 3) score = 0.75 + Math.min(0.15, s.length / h.length / 5);
    else if (s.split(" ").every((t) => tokens.has(t))) score = 0.7;
    else if (s.includes(h) && h.length >= 3) score = 0.55;
    if (score > best.score) best = { score, via: syn };
  }
  return best;
}

function typeScore(kind: ColumnKind, field: FieldDef): number {
  const ok = COMPATIBLE[field.type];
  if (kind === "empty") return 0;
  if (ok[0] === kind) return 1;
  if (ok.includes(kind)) return 0.6;
  return 0;
}

/** Rule-based suggestion for one entity: synonym + type scoring with greedy one-to-one assignment. */
export function suggestForEntity(entity: EntityId, csv: ParsedCsv): Suggestion {
  const def = ENTITIES[entity];
  const cols = csv.profiles.filter((p) => p.kind !== "empty");
  const pairs: { field: FieldDef; col: ColumnProfile; score: number; reason: string }[] = [];
  for (const field of def.fields) {
    for (const col of cols) {
      const t = typeScore(col.kind, field);
      if (t === 0) continue;
      const n = nameScore(col.name, field);
      if (n.score === 0) continue;
      const score = n.score * 0.7 + t * 0.3;
      pairs.push({ field, col, score, reason: `Header “${col.name}” looks like “${n.via}”; values look like ${col.kind}` });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedCols = new Set<string>();
  const chosen = new Map<string, FieldSuggestion>();
  for (const p of pairs) {
    if (chosen.has(p.field.key) || usedCols.has(p.col.name) || p.score < 0.45) continue;
    chosen.set(p.field.key, { field: p.field.key, source: p.col.name, confidence: round(p.score), reason: p.reason });
    usedCols.add(p.col.name);
  }

  const notes: string[] = [];
  // Type-only fallback for required date/time and money fields: if exactly one
  // unused column has the right kind, it's almost certainly the one.
  const requiredKeys = new Set(def.required.flat());
  for (const field of def.fields) {
    if (chosen.has(field.key) || !requiredKeys.has(field.key)) continue;
    if (def.required.some((g) => g.includes(field.key) && g.some((k) => chosen.has(k)))) continue;
    const kinds: ColumnKind[] = field.type === "datetime" ? ["datetime"] : field.type === "money" ? ["money"] : [];
    const candidates = cols.filter((c) => kinds.includes(c.kind) && !usedCols.has(c.name));
    if (candidates.length === 1) {
      chosen.set(field.key, { field: field.key, source: candidates[0].name, confidence: 0.5, reason: `Only ${candidates[0].kind} column left — please check` });
      usedCols.add(candidates[0].name);
    }
  }
  // Date + time in separate columns: use the time column as the source and the date column as dateSource.
  const dateCols = cols.filter((c) => c.kind === "date");
  const timeCols = cols.filter((c) => c.kind === "time");
  const dateCol = dateCols.find((c) => /date|day/.test(normHeader(c.name))) ?? dateCols[0];
  for (const field of def.fields.filter((f) => f.type === "datetime")) {
    const cur = chosen.get(field.key);
    const curKind = cur ? cols.find((c) => c.name === cur.source)?.kind : undefined;
    if (cur && curKind === "time") {
      if (dateCol) {
        cur.dateSource = dateCol.name;
        cur.reason += `; combined with date column “${dateCol.name}”`;
        usedCols.add(dateCol.name);
      } else {
        chosen.delete(field.key);
        notes.push(`“${cur.source}” has times but no date column was found.`);
      }
    } else if (cur && curKind === "date" && timeCols.length) {
      // e.g. "Date" got picked for the start; a free time column carries the clock time.
      const t = timeCols.find((c) => !usedCols.has(c.name) && nameScore(c.name, field).score > 0) ?? timeCols.find((c) => !usedCols.has(c.name));
      if (t) {
        chosen.set(field.key, { field: field.key, source: t.name, dateSource: cur.source, confidence: cur.confidence, reason: `Time from “${t.name}”, date from “${cur.source}”` });
        usedCols.add(t.name);
      }
    }
  }
  // Shift end: often "End"/"Finish" time sharing the same date column as the start.
  if (entity === "shift") {
    const start = chosen.get("start");
    const end = chosen.get("end");
    if (end && start?.dateSource && cols.find((c) => c.name === end.source)?.kind === "time" && !end.dateSource) end.dateSource = start.dateSource;
  }

  const fields: FieldSuggestion[] = def.fields.map((f) => chosen.get(f.key) ?? { field: f.key, source: null, confidence: 0, reason: "No matching column" });
  const s = defaultSpec(entity);
  s.fields = fields.map(({ field, source, dateSource }) => ({ field, source, dateSource: dateSource ?? null }));
  s.dateOrder = csv.dateOrder;
  if (csv.dateOrderAmbiguous) notes.push("Dates are ambiguous (every day ≤ 12). Assumed day/month (UK) — please confirm.");

  // VAT: look for "inc"/"ex" hints in the money headers.
  const moneyHeaders = fields.filter((f) => f.source && ENTITIES[entity].fields.find((d) => d.key === f.field)?.type === "money").map((f) => normHeader(f.source!));
  if (moneyHeaders.some((h) => /\b(inc|incl|including)\b/.test(h))) s.amountsIncludeVat = true;
  else if (moneyHeaders.some((h) => /\b(ex|excl|excluding|net)\b/.test(h)) && !chosen.get("gross")) s.amountsIncludeVat = false;
  if (entity === "shift" && chosen.get("hours")?.source && /min/.test(normHeader(chosen.get("hours")!.source!))) s.durationUnit = "minutes";

  // Fit: required groups satisfied + how much of the file is explained.
  const missing = checkRequired(s);
  const reqScore = 1 - missing.length / def.required.length;
  const mappedConf = fields.filter((f) => f.source).reduce((a, f) => a + f.confidence, 0);
  const coverage = Math.min(1, mappedConf / Math.max(3, Math.min(cols.length, def.fields.length)));
  const fit = round(reqScore * 0.7 + coverage * 0.3);
  return { entity, spec: s, fields, fit, method: "rules", notes };
}

export function suggestAll(csv: ParsedCsv, filename = "", layoutHint?: EntityId): { best: EntityId; byEntity: Record<EntityId, Suggestion> } {
  const byEntity = Object.fromEntries(ENTITY_IDS.map((e) => [e, suggestForEntity(e, csv)])) as Record<EntityId, Suggestion>;
  const sig = signatures(csv, filename);
  if (layoutHint) {
    const cur = sig[layoutHint] ?? { score: 0, why: [] };
    sig[layoutHint] = { score: cur.score + 0.25, why: [...cur.why, layoutHint === "ledger" ? "accounts laid out by month" : "a grid of shift times"] };
  }
  // Ranking uses the unclamped score so two layouts that both fit fully can still be told apart.
  const raw = {} as Record<EntityId, number>;
  for (const e of ENTITY_IDS) {
    const bonus = sig[e] ?? { score: 0, why: [] };
    // Content and filename evidence only break ties between layouts that both fit; they never make a
    // file importable on their own (required fields still decide that).
    raw[e] = byEntity[e].fit + bonus.score;
    byEntity[e].fit = round(Math.max(0, Math.min(1, raw[e])));
    if (bonus.why.length && bonus.score > 0) byEntity[e].notes.push(`Also recognised by: ${bonus.why.join("; ")}.`);
  }
  // Rota (planned) vs timesheet (worked), and the sign convention of bank exports.
  byEntity.shift.spec.shiftKind = /rota|schedule|planned|forecast/i.test(`${filename} ${csv.headers.join(" ")}`) && !/clock|actual|timesheet|worked|punch/i.test(`${filename} ${csv.headers.join(" ")}`) ? "planned" : "actual";
  if (byEntity.shift.spec.shiftKind === "planned") byEntity.shift.notes.push("Looks like a planned rota (not clocked hours). If you also upload timesheets, worked hours win for those days.");
  const amountCol = byEntity.ledger.fields.find((f) => f.field === "amount")?.source;
  if (amountCol) {
    const vals = csv.rows.slice(0, 500).map((r) => parseMoney(r[amountCol])).filter((v): v is number => v !== null);
    const neg = vals.filter((v) => v < 0).length;
    byEntity.ledger.spec.ledgerSign = neg === 0 && vals.length > 0 ? "positive-out" : "negative-out";
    if (neg === 0 && vals.length) byEntity.ledger.notes.push(`“${amountCol}” has no negative amounts, so every row is read as money out (apart from sales/income accounts).`);
  }
  const ranked = [...ENTITY_IDS].sort((a, b) => raw[b] - raw[a]);
  const best = ranked[0];
  const runner = ranked[1];
  if (raw[best] - raw[runner] < 0.05 && raw[runner] > 0.6) {
    byEntity[best].notes.push(`This could also be ${ENTITIES[runner].plural.toLowerCase()} — switch the type if so.`);
  }
  return { best, byEntity };
}

/* ---------- content & filename evidence ---------- */

const FILENAME_HINTS: [EntityId, RegExp][] = [
  ["sale", /sales|till|epos|pos\b|transactions|items?[-_ ]sold|takings|z[-_ ]?read|orders/i],
  ["shift", /rota|timesheet|shifts?|clock|hours|labou?r|deputy|planday|rotacloud|7shifts|bizimply/i],
  ["cost", /overheads?|bills|expenses|outgoings|fixed[-_ ]costs/i],
  ["purchase", /purchases?|invoices?|deliver(y|ies)[-_ ]notes?|suppliers?|waste|wastage|orders?[-_ ]to/i],
  ["marketing", /marketing|campaigns?|ads?\b|adverts?|meta|facebook|instagram|google[-_ ]ads/i],
  ["recipe", /recipes?|costings?|dish[-_ ]costs?|menu[-_ ]costs?|gp[-_ ]sheet|spec[-_ ]sheets?/i],
  ["stockcount", /stock[-_ ]?take|stock[-_ ]?count|inventory|stock[-_ ]levels|closing[-_ ]stock/i],
  ["booking", /bookings?|reservations?|opentable|resdiary|sevenrooms|resy|covers/i],
  ["payout", /payouts?|statements?|settlements?|deliveroo|uber|just[-_ ]?eat|stripe|sumup|dojo|zettle|remittance|invoice[-_ ]?statement/i],
  ["payroll", /payroll|payslips?|p32|pay[-_ ]run|wages[-_ ]report|brightpay|sage[-_ ]payroll|moneysoft/i],
  ["cashup", /cash[-_ ]?ups?|cashing[-_ ]up|end[-_ ]of[-_ ]day|eod|banking|reconciliation|till[-_ ]?count/i],
  ["ledger", /bank|statement|transactions|xero|quickbooks|qbo|sage|ledger|nominal|account[-_ ]transactions|p&l|profit[-_ ]and[-_ ]loss|pnl|p[-_ ]?and[-_ ]?l|management[-_ ]accounts/i],
  ["review", /reviews?|ratings?|feedback|tripadvisor|google[-_ ]reviews/i],
];

const PROVIDER_RE = /deliveroo|uber\s*eats|just\s*eat|stripe|sumup|dojo|square|zettle|worldpay|opentable|resdiary/i;
const STATUS_RE = /seated|no.?show|cancel|confirmed|completed|walk.?in|arrived|left/i;
const BANK_WORDS = /direct debit|\bdd\b|standing order|\bfpi\b|\bfpo\b|card payment|faster payment|\bbacs\b|transfer|\bpos\b|contactless|chaps/i;

function signatures(csv: ParsedCsv, filename: string): Partial<Record<EntityId, { score: number; why: string[] }>> {
  const out: Partial<Record<EntityId, { score: number; why: string[] }>> = {};
  const add = (e: EntityId, score: number, why: string) => {
    const cur = out[e] ?? { score: 0, why: [] };
    cur.score += score;
    cur.why.push(why);
    out[e] = cur;
  };
  const base = filename.replace(/\.[a-z0-9]+$/i, "");
  for (const [e, re] of FILENAME_HINTS) if (re.test(base)) add(e, 0.06, "the file name");

  const rows = csv.rows.slice(0, 400);
  const cols = csv.profiles.filter((p) => p.kind !== "empty");
  const vals = (name: string) => rows.map((r) => (r[name] ?? "").trim()).filter(Boolean);
  const nums = (name: string) => vals(name).map((v) => parseMoney(v) ?? parseNumber(v)).filter((v): v is number => v !== null);
  const textCols = cols.filter((c) => c.kind === "text");
  const numCols = cols.filter((c) => c.kind === "number" || c.kind === "money");
  const dateCols = cols.filter((c) => c.kind === "date" || c.kind === "datetime");
  const hasTimes = cols.some((c) => c.kind === "time" || c.kind === "datetime");

  // Reviews: a 1–5 (or 1–10) score next to long free text.
  const longText = textCols.find((c) => {
    const v = vals(c.name);
    return v.length && v.reduce((a, x) => a + x.length, 0) / v.length > 45;
  });
  const starCol = numCols.find((c) => {
    const n = nums(c.name);
    return n.length > 3 && n.every((x) => x >= 0 && x <= 10) && new Set(n).size <= 11;
  });
  if (longText && starCol) add("review", 0.15, `scores in “${starCol.name}” next to written comments`);

  // Bank / accounts: signed amounts and bank-style narratives.
  for (const c of numCols) {
    const n = nums(c.name);
    if (n.length > 5 && n.some((x) => x < 0) && n.some((x) => x > 0) && textCols.some((t) => vals(t.name).some((v) => BANK_WORDS.test(v)))) {
      add("ledger", 0.15, "money in and out with bank-style descriptions");
      break;
    }
  }
  if (textCols.some((t) => vals(t.name).filter((v) => BANK_WORDS.test(v)).length > rows.length * 0.2)) add("ledger", 0.05, "bank payment types");

  // Bookings: party sizes (1–30) and booking statuses.
  if (textCols.some((t) => vals(t.name).filter((v) => STATUS_RE.test(v)).length > rows.length * 0.5) && numCols.some((c) => {
    const n = nums(c.name);
    return n.length > 3 && n.every((x) => Number.isInteger(x) && x >= 1 && x <= 40);
  })) add("booking", 0.15, "party sizes and booking statuses");

  // Payout statements: provider names in the rows.
  if (textCols.some((t) => vals(t.name).filter((v) => PROVIDER_RE.test(v)).length > rows.length * 0.5)) add("payout", 0.05, "payment or delivery provider names");

  // Recipes: no dates, a dish name column and small money values (portion costs).
  if (!dateCols.length && textCols.length && numCols.some((c) => {
    const n = nums(c.name);
    return n.length > 2 && n.every((x) => x >= 0 && x < 60);
  })) add("recipe", 0.05, "dish names with small costs and no date column");

  // Stock takes: very few distinct dates, many items.
  if (dateCols.length && textCols.length) {
    const d = new Set(vals(dateCols[0].name));
    if (d.size <= 6 && rows.length > 15) add("stockcount", 0.08, "many items counted on a few dates");
  }

  // Cash-ups: one row per day with cash amounts.
  if (dateCols.length && !hasTimes && rows.length > 3) {
    const d = vals(dateCols[0].name);
    if (new Set(d).size === d.length && /cash|float|bank|count|declared|over|short/i.test(csv.headers.join(" "))) add("cashup", 0.08, "one row per day with cash figures");
  }

  // Shifts: plausible hourly rates (£8–£60) with times or hours.
  if ((hasTimes || cols.some((c) => c.kind === "duration")) && numCols.some((c) => {
    const n = nums(c.name);
    return n.length > 3 && n.every((x) => x >= 8 && x <= 60) && /rate|wage|pay/i.test(c.name);
  })) add("shift", 0.06, "hourly pay rates with times or hours");

  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;
