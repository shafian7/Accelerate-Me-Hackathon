import type { MappingSpec } from "./mapping";
import type { FieldSuggestion, Suggestion } from "./suggest";
import type { Template } from "./templates";

/** A saved or built-in layout turned into a ready mapping suggestion (no AI needed). */
export function fromTemplate(t: Template, dateOrder?: MappingSpec["dateOrder"]): Suggestion {
  const fields: FieldSuggestion[] = t.spec.fields.map((f) => ({ ...f, confidence: f.source ? 1 : 0, reason: f.source ? `Saved template “${t.name}”` : "Not used by this template" }));
  return {
    entity: t.entity,
    spec: { ...t.spec, dateOrder: dateOrder ?? t.spec.dateOrder },
    fields,
    fit: 1,
    method: "template",
    templateId: t.id,
    templateName: t.name,
    notes: [`Recognised as “${t.name}”${t.builtIn ? "" : " (a mapping you saved)"} — no AI needed.`],
  };
}
