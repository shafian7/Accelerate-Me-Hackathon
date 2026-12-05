import { ENTITIES, ENTITY_IDS, type EntityId, type FieldDef } from "./canonical";
import type { ColumnKind, ColumnProfile, ParsedCsv } from "./csv";
import { checkRequired, defaultSpec, type FieldMapping, type MappingSpec } from "./mapping";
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

export function suggestAll(csv: ParsedCsv): { best: EntityId; byEntity: Record<EntityId, Suggestion> } {
  const byEntity = Object.fromEntries(ENTITY_IDS.map((e) => [e, suggestForEntity(e, csv)])) as Record<EntityId, Suggestion>;
  const best = ENTITY_IDS.reduce((a, b) => (byEntity[b].fit > byEntity[a].fit ? b : a));
  return { best, byEntity };
}

const round = (n: number) => Math.round(n * 100) / 100;
