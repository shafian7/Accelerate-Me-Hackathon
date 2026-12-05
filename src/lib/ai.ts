import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { ENTITIES, ENTITY_IDS, type EntityId } from "./canonical";
import type { ParsedCsv } from "./csv";
import { checkRequired, defaultSpec } from "./mapping";
import type { FieldSuggestion, Suggestion } from "./suggest";

/**
 * AI mapping suggestion. Only column names and up to 5 sample values per
 * column are sent to Claude — never the whole file. The output is a
 * *suggestion* the user confirms; imports always run the deterministic spec.
 */

const MappingSchema = z.object({
  entity: z.enum(ENTITY_IDS as [EntityId, ...EntityId[]]),
  dateOrder: z.enum(["dmy", "mdy", "ymd"]),
  amountsIncludeVat: z.boolean(),
  /** Shifts only: is this a planned rota or hours actually worked? */
  shiftKind: z.enum(["actual", "planned"]),
  /** Bank/accounts with one amount column: does a negative or a positive number mean money out? */
  ledgerSign: z.enum(["negative-out", "positive-out"]),
  fields: z.array(
    z.object({
      field: z.string(),
      source: z.string().nullable(),
      dateSource: z.string().nullable(),
      confidence: z.number(),
      reason: z.string(),
    }),
  ),
  notes: z.array(z.string()),
});

export function aiEnabled(): boolean {
  return process.env.PROFITLENS_AI !== "off";
}

function describeEntities(): string {
  return ENTITY_IDS.map((id) => {
    const e = ENTITIES[id];
    const req = e.required.map((g) => g.join(" or ")).join("; ");
    const fields = e.fields.map((f) => `  - ${f.key} (${f.type}): ${f.description}`).join("\n");
    return `${id} — ${e.description}\n  Required: ${req}\n${fields}`;
  }).join("\n\n");
}

export async function suggestWithAi(csv: ParsedCsv, filename: string): Promise<Suggestion | null> {
  if (!aiEnabled()) return null;
  const columns = csv.profiles.map((p) => ({ column: p.name, detectedType: p.kind, filled: `${Math.round(p.filled * 100)}%`, samples: p.samples }));

  let client: Anthropic;
  try {
    client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
  } catch {
    return null; // no credentials: caller falls back to the rule-based mapper
  }

  try {
    const response = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 8000,
      output_config: { format: zodOutputFormat(MappingSchema), effort: "low" },
      system:
        "You map spreadsheet exports from UK restaurants, cafés, bars and takeaways (tills, rotas, payroll, delivery-app statements, " +
        "card-processor payouts, booking systems, stock takes, recipe costings, cash-ups, bank and accounting exports, reviews) onto a fixed data model. " +
        "Pick the one entity the file describes, then map each field of that entity to at most one source column (or null). " +
        "Use only column names that appear exactly in the input. For a datetime field whose date and time are in separate columns, " +
        "set source to the time column and dateSource to the date column; otherwise dateSource is null. " +
        "The same column can be a dateSource for several fields. Confidence is 0 to 1. Keep reasons under 15 words. " +
        "UK businesses usually write dates day/month/year and till prices usually include VAT. " +
        "Use notes for anything the owner should double-check (ambiguous dates, refunds shown as negatives, etc.).",
      messages: [
        {
          role: "user",
          content: `Data model:\n\n${describeEntities()}\n\nFile: ${filename} (${csv.rows.length} rows)\nColumns with sample values:\n${JSON.stringify(columns, null, 1)}`,
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return null;
    return toSuggestion(response.parsed_output, csv);
  } catch (err) {
    console.warn("[ai] mapping suggestion failed, using rules:", err instanceof Error ? err.message : err);
    return null;
  }
}

function toSuggestion(out: z.infer<typeof MappingSchema>, csv: ParsedCsv): Suggestion {
  const entity = out.entity as EntityId;
  const headers = new Set(csv.headers);
  const valid = (c: string | null) => (c && headers.has(c) ? c : null);
  const byField = new Map(out.fields.map((f) => [f.field, f]));
  const notes = [...out.notes];

  const fields: FieldSuggestion[] = ENTITIES[entity].fields.map((def) => {
    const f = byField.get(def.key);
    const source = valid(f?.source ?? null);
    if (f?.source && !source) notes.push(`AI suggested a column “${f.source}” that isn't in the file; ignored.`);
    return {
      field: def.key,
      source,
      dateSource: source ? valid(f?.dateSource ?? null) : null,
      confidence: source ? Math.max(0, Math.min(1, f?.confidence ?? 0.5)) : 0,
      reason: f?.reason ?? "Not mapped",
    };
  });

  const spec = defaultSpec(entity);
  spec.fields = fields.map(({ field, source, dateSource }) => ({ field, source, dateSource }));
  spec.dateOrder = out.dateOrder;
  spec.amountsIncludeVat = out.amountsIncludeVat;
  if (entity === "shift") spec.shiftKind = out.shiftKind;
  if (entity === "ledger") spec.ledgerSign = out.ledgerSign;
  const missing = checkRequired(spec);
  return { entity, spec, fields, fit: missing.length ? 0.5 : 0.95, method: "ai", notes };
}
