import { createHash } from "crypto";
import { ENTITIES, type AnyRecord, type SaleRecord, type ShiftRecord } from "./canonical";
import { parseCsv } from "./csv";
import { normaliseLayout } from "./layout";
import { suggestWithAi } from "./ai";
import { checkRequired, execute, type MappingSpec } from "./mapping";
import { OVERLAP_ASK_DAYS, overlapWith, seriesKeyFor, seriesOf } from "./history";
import { deleteDataset, loadRecordsOf, readRaw, newId, readWorkspace, saveRaw, saveRecords, updateWorkspace, type Dataset, type Upload } from "./store";
import { suggestAll } from "./suggest";
import { BUILT_IN_TEMPLATES, matchTemplate, normHeader, sameColumns, type Template } from "./templates";
import { fromTemplate } from "./fromTemplate";

/** Auto-import only when almost every row reads cleanly with the remembered mapping. */
const AUTO_MAX_ERROR_SHARE = 0.02;

/** Step 1: store the raw file, then suggest a mapping: template → AI → rules. */
export async function createUpload(filename: string, rawText: string, opts: { useAi: boolean }): Promise<{ upload: Upload; remembered: Template | null }> {
  // Report titles, totals, two-line headers and wide day/month layouts are straightened out first;
  // the cleaned table is what gets stored, so preview and import read exactly the same thing.
  const layout = normaliseLayout(rawText);
  const text = layout.text;
  const csv = parseCsv(text);
  if (!csv.headers.length || !csv.rows.length) throw new Error("That file has no header row or no data rows.");
  const { best, byEntity } = suggestAll(csv, filename, layout.hint);
  let chosen = best;

  const ws = await readWorkspace();
  const tmatch = matchTemplate(csv.headers, [...ws.templates, ...BUILT_IN_TEMPLATES]);
  if (tmatch) {
    const t = tmatch.template;
    byEntity[t.entity] = fromTemplate(t, csv.dateOrderAmbiguous ? undefined : csv.dateOrder);
    chosen = t.entity;
  } else if (opts.useAi) {
    const ai = await suggestWithAi(csv, filename);
    if (ai) {
      byEntity[ai.entity] = ai;
      chosen = ai.entity;
    } else {
      byEntity[best].notes.unshift("AI mapping unavailable — suggested with built-in rules.");
    }
  }

  const upload: Upload = { id: newId(), filename, uploadedAt: new Date().toISOString(), rowCount: csv.rows.length, headers: csv.headers, profiles: csv.profiles, dateOrderAmbiguous: csv.dateOrderAmbiguous, best: chosen, suggestions: byEntity, layoutNotes: layout.notes };
  // The owner already confirmed a file with exactly these columns: it can import without review.
  const remembered = tmatch && !tmatch.template.builtIn && sameColumns(csv.headers, tmatch.template.headers) ? tmatch.template : null;
  await saveRaw(upload.id, text);
  await updateWorkspace((w) => {
    w.uploads = [upload, ...w.uploads].slice(0, 30);
  });
  return { upload, remembered };
}

/** A rules/AI suggestion this sure of itself, on a file that reads this cleanly, can import without a check. */
const AUTO_MIN_FIT = 0.9;

/**
 * Upload + import in one go when the layout was confirmed before (or, with `auto`, when the
 * detection is confident and the rows read cleanly). Otherwise returns the upload for review.
 */
export async function uploadAndMaybeImport(filename: string, text: string, opts: { useAi: boolean; auto?: boolean }) {
  const { upload, remembered } = await createUpload(filename, text, opts);
  const sugg = upload.suggestions[upload.best];
  // UK venues write day/month, so "every day ≤ 12" alone doesn't stop an automatic import
  // (the queue shows the assumption and every import can be undone).
  const confident =
    !!opts.auto &&
    sugg.fit >= AUTO_MIN_FIT &&
    !checkRequired(sugg.spec).length &&
    !sugg.notes.some((n) => /could also be|please check|columns have no (dates|year)/i.test(n)) &&
    !(upload.layoutNotes ?? []).some((n) => /columns have no (dates|year)/i.test(n));
  if (!remembered && !confident) return { upload, dataset: null, reviewReason: null };
  const spec = remembered ? upload.suggestions[remembered.entity].spec : sugg.spec;
  const res = execute(spec, parseCsv(await readRaw(upload.id)).rows);
  if (!res.records.length || res.errors.length > res.records.length * AUTO_MAX_ERROR_SHARE) {
    return { upload, dataset: null, reviewReason: remembered ? `Your saved matching for this layout couldn't read ${res.errors.length} rows, so please check it.` : null };
  }
  const ov = await seriesOverlap(spec, upload.headers, res.records);
  if (ov.askSite) {
    return { upload, dataset: null, reviewReason: `This file covers ${ov.days.length} days you already have (${ov.days[0]} to ${ov.days[ov.days.length - 1]}). Is it an updated export, or another site?` };
  }
  const dataset = await commitUpload(upload.id, spec);
  return { upload, dataset, reviewReason: null };
}

export async function getUpload(id: string) {
  const ws = await readWorkspace();
  return ws.uploads.find((u) => u.id === id) ?? null;
}

/** Step 2: run the spec on the whole file (nothing saved) and build a sanity check. */
export async function previewUpload(id: string, spec: MappingSpec) {
  const upload = await getUpload(id);
  if (!upload) throw new Error("Upload not found");
  const csv = parseCsv(await readRaw(id));
  const missing = checkRequired(spec);
  if (missing.length) return { ok: false as const, missing };
  const res = execute(spec, csv.rows);
  const overlap = await seriesOverlap(spec, upload.headers, res.records);
  return {
    ok: true as const,
    overlap,
    total: csv.rows.length,
    imported: res.records.length,
    skippedDuplicates: res.skippedDuplicates,
    duplicateRows: res.duplicateRows,
    errorCount: res.errors.length,
    errors: res.errors.slice(0, 8),
    sample: res.records.slice(0, 8),
    sanity: sanity(spec, res.records),
  };
}

/** Plain-English totals the owner can recognise ("does £X look right?"). */
function sanity(spec: MappingSpec, records: AnyRecord[]): string[] {
  const gbp = (n: number) => `£${n.toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
  if (!records.length) return ["No rows could be read with this mapping."];
  if (spec.entity === "sale") {
    const rs = records as SaleRecord[];
    const ds = rs.map((r) => r.occurredAt.slice(0, 10)).sort();
    const days = new Set(ds).size;
    const net = rs.reduce((a, r) => a + r.net, 0);
    const byDay = new Map<string, number>();
    for (const r of rs) byDay.set(r.occurredAt.slice(0, 10), (byDay.get(r.occurredAt.slice(0, 10)) ?? 0) + r.net);
    const busiest = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
    const hours = rs.map((r) => Number(r.occurredAt.slice(11, 13)));
    const allMidnight = hours.every((h) => h === 0);
    return [
      `${gbp(net)} net sales (ex VAT) from ${ds[0]} to ${ds[ds.length - 1]} — ${days} trading days, about ${gbp(net / Math.max(1, days))} a day.`,
      `Busiest day: ${busiest[0]} with ${gbp(busiest[1])}.`,
      allMidnight ? "⚠ Every sale is at 00:00 — map a time column to unlock profit-by-hour." : `Trading hours seen: ${String(Math.min(...hours)).padStart(2, "0")}:00 to ${String(Math.max(...hours) + 1).padStart(2, "0")}:00.`,
    ];
  }
  if (spec.entity === "shift") {
    const rs = records as ShiftRecord[];
    const hours = rs.reduce((a, r) => a + r.hours, 0);
    const cost = rs.reduce((a, r) => a + r.cost, 0);
    const people = new Set(rs.map((r) => r.person).filter(Boolean)).size;
    return [
      `${rs.length} shifts, ${hours.toFixed(0)} hours, ${gbp(cost)} wage cost including ${Math.round(spec.labourOncost * 100)}% on-costs where only a rate was given.`,
      `Average £${(cost / Math.max(1, hours)).toFixed(2)} per hour${people ? `, ${people} different staff` : ""}.`,
    ];
  }
  if (spec.entity === "cost") {
    const total = records.reduce((a, r) => a + (r as { monthly: number }).monthly, 0);
    return [`${records.length} overheads adding up to ${gbp(total)} a month (annual and quarterly bills spread monthly).`];
  }
  if (spec.entity === "purchase") {
    const rs = records as import("./canonical").PurchaseRecord[];
    const bought = rs.filter((r) => r.kind === "purchase");
    const waste = rs.filter((r) => r.kind === "waste");
    const ds = rs.map((r) => r.date).sort();
    return [
      `${gbp(bought.reduce((a, r) => a + r.amount, 0))} of stock bought from ${new Set(bought.map((r) => r.supplier).filter(Boolean)).size} suppliers, ${ds[0]} to ${ds[ds.length - 1]}.`,
      waste.length ? `${waste.length} waste entries worth ${gbp(waste.reduce((a, r) => a + r.amount, 0))}.` : "No waste rows found — mark them with a type like “Waste” to track waste.",
    ];
  }
  const sumOf = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
  const span = (ds: string[]) => {
    const s2 = [...ds].sort();
    return s2.length ? `${s2[0]} to ${s2[s2.length - 1]}` : "no dates";
  };
  if (spec.entity === "recipe") {
    const rs = records as import("./canonical").RecipeRecord[];
    const dishes = new Set(rs.map((r) => r.item)).size;
    const withPrice = rs.filter((r) => r.price !== null);
    const gp = withPrice.length ? 1 - sumOf(withPrice, (r) => r.cost) / sumOf(withPrice, (r) => r.price ?? 0) : null;
    return [
      `${dishes} dishes${rs.some((r) => r.ingredient) ? ` built from ${rs.length} ingredient lines` : ""}.`,
      gp !== null ? `Average gross profit on menu price (ex VAT): ${Math.round(gp * 100)}%.` : "No selling prices mapped — add them to see GP per dish.",
    ];
  }
  if (spec.entity === "stockcount") {
    const rs = records as import("./canonical").StockCountRecord[];
    const dates = [...new Set(rs.map((r) => r.date))].sort();
    return [`${dates.length} stock take${dates.length > 1 ? "s" : ""} (${dates.join(", ").slice(0, 80)}), ${rs.length} lines.`, `Latest count is worth ${gbp(sumOf(rs.filter((r) => r.date === dates[dates.length - 1]), (r) => r.value))}.`];
  }
  if (spec.entity === "booking") {
    const rs = records as import("./canonical").BookingRecord[];
    const covers = sumOf(rs, (r) => r.covers);
    const noShow = sumOf(rs.filter((r) => r.status === "no-show"), (r) => r.covers);
    return [`${rs.length} bookings, ${covers.toLocaleString("en-GB")} covers, ${span(rs.map((r) => r.at.slice(0, 10)))}.`, `No-shows: ${noShow} covers (${covers ? Math.round((noShow / covers) * 100) : 0}%).`];
  }
  if (spec.entity === "payout") {
    const rs = records as import("./canonical").PayoutRecord[];
    const gross = sumOf(rs, (r) => r.gross ?? 0);
    const fees = sumOf(rs, (r) => r.fees);
    return [`${rs.length} statement lines, ${span(rs.map((r) => r.date))}: ${gbp(gross)} gross, ${gbp(fees)} kept in fees/commission${gross ? ` (${((fees / gross) * 100).toFixed(1)}%)` : ""}.`];
  }
  if (spec.entity === "payroll") {
    const rs = records as import("./canonical").PayrollRecord[];
    const on = sumOf(rs, (r) => (r.employerNi ?? 0) + (r.pension ?? 0));
    return [`${rs.length} payslip lines, ${span(rs.map((r) => r.periodEnd))}: ${gbp(sumOf(rs, (r) => r.gross))} gross pay${on ? ` + ${gbp(on)} employer NI & pension` : ""}.`];
  }
  if (spec.entity === "cashup") {
    const rs = records as import("./canonical").CashupRecord[];
    const short = sumOf(rs.filter((r) => r.variance < 0), (r) => -r.variance);
    return [`${rs.length} cash-ups, ${span(rs.map((r) => r.date))}. Cash short on ${rs.filter((r) => r.variance < -0.5).length} days, ${gbp(short)} in total.`];
  }
  if (spec.entity === "ledger") {
    const rs = records as import("./canonical").LedgerRecord[];
    return [`${rs.length} transactions, ${span(rs.map((r) => r.date))}: ${gbp(sumOf(rs.filter((r) => r.amount > 0), (r) => r.amount))} out, ${gbp(Math.abs(sumOf(rs.filter((r) => r.amount < 0), (r) => r.amount)))} in. We'll sort the payments into cost lines.`];
  }
  if (spec.entity === "review") {
    const rs = records as import("./canonical").ReviewRecord[];
    return [`${rs.length} reviews, ${span(rs.map((r) => r.date))}, average ${(sumOf(rs, (r) => r.rating) / rs.length).toFixed(2)}★.`];
  }
  const spend = records.reduce((a, r) => a + (r as { spend: number }).spend, 0);
  const withCode = records.filter((r) => (r as { promoCode: string | null }).promoCode).length;
  return [`${records.length} campaigns, ${gbp(spend)} total spend. ${withCode} of them have a promo code that can be matched to sales.`];
}

/**
 * How a new upload lines up with the history already stored for its series.
 * askSite = many shared days and no site column: could be an update OR another site.
 */
export async function seriesOverlap(spec: MappingSpec, headers: string[], records: AnyRecord[], site?: string | null) {
  const ws = await readWorkspace();
  const key = seriesKeyFor(spec.entity, headers, site);
  const same = ws.datasets.filter((d) => seriesOf(d) === key);
  if (!same.length) return { days: [] as string[], askSite: false };
  const { days, incomingHasSites } = overlapWith(spec.entity, records, await loadRecordsOf(same.map((d) => d.id)));
  return { days, askSite: !site && !incomingHasSites && days.length >= OVERLAP_ASK_DAYS };
}

/** Step 3: import for real and remember the mapping for files with the same columns. */
export async function commitUpload(id: string, spec: MappingSpec, opts: { templateName?: string; site?: string | null } = {}): Promise<Dataset & { updatedDays: string[] }> {
  const saveTemplateName = opts.templateName;
  const site = opts.site?.trim() || null;
  const upload = await getUpload(id);
  if (!upload) throw new Error("Upload not found");
  const missing = checkRequired(spec);
  if (missing.length) throw new Error(missing.join("; "));
  const raw = await readRaw(id);
  const csv = parseCsv(raw);
  const res = execute(spec, csv.rows);
  const suggestion = upload.suggestions[spec.entity];
  const dates = res.records.map(recordDate).filter((d): d is string => !!d).sort();
  const layoutName = suggestion?.templateName ?? (saveTemplateName?.trim() || `${upload.filename.replace(/\.[^.]+$/, "")} layout`);
  const { days: updatedDays } = await seriesOverlap(spec, upload.headers, res.records, site);
  const ds: Dataset = {
    id: newId(),
    uploadId: id,
    filename: upload.filename,
    entity: spec.entity,
    spec,
    importedAt: new Date().toISOString(),
    recordCount: res.records.length,
    errorCount: res.errors.length,
    errorsSample: res.errors.slice(0, 20),
    skippedDuplicates: res.skippedDuplicates,
    method: suggestion?.method ?? "rules",
    templateName: layoutName,
    seriesKey: seriesKeyFor(spec.entity, upload.headers, site),
    site,
    contentHash: createHash("sha256").update(raw.replace(/\r\n/g, "\n").trim()).digest("hex").slice(0, 16),
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };
  await saveRecords(ds.id, res.records);
  await updateWorkspace((ws) => {
    // The exact same file again replaces the earlier copy. Anything else joins its series' history,
    // where the newest upload wins for each day + site (weekly exports often reuse one filename).
    ws.datasets = [ds, ...ws.datasets.filter((d) => !(d.entity === ds.entity && d.contentHash === ds.contentHash))];
    // Remember this layout so the next file with the same columns imports without review.
    const t: Template = {
      id: `user-${newId()}`,
      name: layoutName.slice(0, 80),
      source: "Saved by you",
      builtIn: false,
      entity: spec.entity,
      headers: upload.headers.map(normHeader),
      spec,
      createdAt: new Date().toISOString(),
    };
    ws.templates = [t, ...ws.templates.filter((x) => !(x.entity === t.entity && sameColumns(x.headers, t.headers)) && x.name !== t.name)].slice(0, 50);
  });
  return { ...ds, updatedDays };
}

function recordDate(r: AnyRecord): string | null {
  const x = r as { occurredAt?: string; start?: string; date?: string };
  return (x.occurredAt ?? x.start ?? x.date ?? null)?.slice(0, 10) ?? null;
}

/** Undo an import and forget its remembered layout, so the next upload of that file is reviewed. */
export async function undoImport(datasetId: string) {
  await updateWorkspace((ws) => {
    const ds = ws.datasets.find((d) => d.id === datasetId);
    if (!ds) return;
    const upload = ws.uploads.find((u) => u.id === ds.uploadId);
    if (upload) ws.templates = ws.templates.filter((t) => !(t.entity === ds.entity && sameColumns(t.headers, upload.headers)));
  });
  await deleteDataset(datasetId);
}

export const entityLabel = (e: keyof typeof ENTITIES) => ENTITIES[e].plural;
