"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ENTITIES, ENTITY_IDS, type EntityId } from "@/lib/canonical";
import type { MappingSpec } from "@/lib/mapping";
import type { Upload } from "@/lib/store";
import type { FieldSuggestion } from "@/lib/suggest";

type Preview =
  | { ok: false; missing: string[] }
  | { ok: true; total: number; imported: number; skippedDuplicates: number; duplicateRows: number; errorCount: number; errors: { row: number; message: string }[]; sample: Record<string, unknown>[]; sanity: string[]; overlap: { days: string[]; askSite: boolean } };

const METHOD_LABEL = { template: "Recognised format", ai: "Suggested by AI", rules: "Suggested by built-in rules" } as const;

function missingRequired(spec: MappingSpec): string[] {
  const def = ENTITIES[spec.entity];
  const mapped = new Set(spec.fields.filter((f) => f.source).map((f) => f.field));
  return def.required.filter((g) => !g.some((k) => mapped.has(k))).map((g) => g.map((k) => def.fields.find((f) => f.key === k)?.label).join(" or "));
}

export default function UploadFlow() {
  const [file, setFile] = useState<File | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [entity, setEntity] = useState<EntityId>("sale");
  const [specs, setSpecs] = useState<Record<EntityId, MappingSpec> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [reviewReason, setReviewReason] = useState<string | null>(null);
  const [otherSite, setOtherSite] = useState(false);
  const [siteName, setSiteName] = useState("");
  const router = useRouter();

  async function send() {
    if (!file) return;
    setBusy(useAi ? "Reading your columns (AI suggestion can take ~15s)…" : "Reading your columns…");
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("useAi", String(useAi));
    try {
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const u = json.upload as Upload;
      if (json.dataset) {
        // Same columns as a file the owner confirmed before: imported already, straight to the analysis.
        const q = new URLSearchParams({ imported: json.dataset.entity, n: String(json.dataset.recordCount), skipped: String(json.dataset.errorCount), ds: json.dataset.id, auto: "1" });
        if (json.dataset.updatedDays?.length) q.set("updated", String(json.dataset.updatedDays.length));
        router.push(`/insights?${q}`);
        router.refresh();
        return;
      }
      setUpload(u);
      setEntity(u.best);
      setSpecs(Object.fromEntries(ENTITY_IDS.map((e) => [e, u.suggestions[e].spec])) as Record<EntityId, MappingSpec>);
      setPreview(null);
      setShowAll(false);
      setReviewReason(json.reviewReason ?? null);
      // Check the totals straight away when nothing required is missing.
      const first = u.suggestions[u.best].spec;
      if (!missingRequired(first).length) await runPreview(first, u.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  }

  const spec = specs?.[entity];
  const suggestion = upload?.suggestions[entity];
  const profiles = useMemo(() => new Map(upload?.profiles.map((p) => [p.name, p]) ?? []), [upload]);
  const missing = spec ? missingRequired(spec) : [];

  function setSpec(patch: Partial<MappingSpec>) {
    if (!specs || !spec) return;
    setSpecs({ ...specs, [entity]: { ...spec, ...patch } });
    setPreview(null);
  }
  function setField(field: string, patch: { source?: string | null; dateSource?: string | null }) {
    if (!spec) return;
    setSpec({ fields: spec.fields.map((f) => (f.field === field ? { ...f, ...patch } : f)) });
  }

  async function runPreview(override?: MappingSpec, uploadId?: string) {
    const spec = override ?? specs?.[entity];
    const id = uploadId ?? upload?.id;
    if (!id || !spec) return;
    setBusy("Checking every row…");
    setError(null);
    try {
      const res = await fetch(`/api/uploads/${id}/preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec, site: otherSite ? siteName.trim() : null }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPreview(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preview failed");
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    if (!upload || !spec) return;
    setBusy("Importing…");
    setError(null);
    try {
      const res = await fetch(`/api/uploads/${upload.id}/commit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec, site: otherSite ? siteName.trim() : null }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      // Back to the workspace, which shows the updated figures and what was imported.
      const q = new URLSearchParams({ imported: entity, n: String(json.dataset.recordCount), skipped: String(json.dataset.errorCount) });
      q.set("saved", "1");
      if (json.dataset.updatedDays?.length) q.set("updated", String(json.dataset.updatedDays.length));
      router.push(`/workspace?${q}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setUpload(null);
    setSpecs(null);
    setPreview(null);
    setFile(null);
    setReviewReason(null);
    setOtherSite(false);
    setSiteName("");
  }

  // Fields worth asking about: required and unmatched, or matched with low confidence.
  const fieldDefs = ENTITIES[entity].fields;
  const attention = !spec || !suggestion ? [] : fieldDefs.filter((def) => {
    const f = spec.fields.find((x) => x.field === def.key)!;
    const sug = suggestion.fields.find((x) => x.field === def.key);
    const group = ENTITIES[entity].required.find((g) => g.includes(def.key));
    const coveredByAlt = !f.source && !!group?.some((k) => k !== def.key && spec.fields.find((x) => x.field === k)?.source);
    if (!f.source) return !!group && !coveredByAlt;
    const untouched = sug && sug.source === f.source;
    return !!untouched && sug.confidence < 0.8;
  });
  const matched = !spec ? [] : fieldDefs.filter((def) => spec.fields.find((x) => x.field === def.key)?.source && !attention.includes(def));

  if (!upload || !spec || !suggestion) {
    return (
      <div className="card space-y-4">
        <label className="flex flex-col gap-2">
          <span className="label">CSV export</span>
          <input type="file" accept=".csv,text/csv" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
          <span>
            Use AI to suggest the mapping for unfamiliar layouts
            <span className="block text-xs text-stone-500">Only the column names and up to 5 example values per column are sent to Claude — never the whole file. Known formats and your saved mappings never use AI.</span>
          </span>
        </label>
        <button className="btn" disabled={!file || !!busy} onClick={send}>{busy ?? "Read file"}</button>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{upload.filename}</h2>
            <p className="text-sm text-stone-600">{upload.rowCount.toLocaleString("en-GB")} rows · {upload.headers.length} columns</p>
          </div>
          <button className="btn-ghost" onClick={reset}>Choose a different file</button>
        </div>
        <div>
          <div className="label mb-2">This file contains</div>
          <div className="flex flex-wrap gap-2">
            {ENTITY_IDS.map((e) => (
              <button key={e} onClick={() => { setEntity(e); setPreview(null); if (specs && !missingRequired(specs[e]).length) runPreview(specs[e]); }} className={`rounded-lg border px-3 py-2 text-left text-sm ${e === entity ? "border-ink bg-brand-soft" : "border-stone-200 bg-white hover:bg-stone-50"}`}>
                <div className="font-medium">{ENTITIES[e].plural}</div>
                <div className="text-xs text-stone-500">{upload.suggestions[e].method !== "rules" ? METHOD_LABEL[upload.suggestions[e].method] : `fit ${Math.round(upload.suggestions[e].fit * 100)}%`}</div>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-500">{ENTITIES[entity].description}</p>
        </div>
        {reviewReason && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{reviewReason}</p>}
        {suggestion.notes.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {suggestion.notes.map((n, i) => <li key={i}>• {n}</li>)}
          </ul>
        )}
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{attention.length ? `${attention.length} thing${attention.length > 1 ? "s" : ""} to check` : "Columns matched"}</h3>
          <span className="pill bg-stone-100 text-stone-700">{METHOD_LABEL[suggestion.method]}{suggestion.templateName ? `: ${suggestion.templateName}` : ""}</span>
        </div>
        {attention.length === 0 ? (
          <p className="mt-2 text-sm text-stone-700">
            All {matched.length} columns we need were matched with confidence: {matched.map((d) => `${d.label} → “${spec.fields.find((f) => f.field === d.key)!.source}”`).join(", ")}.
          </p>
        ) : (
          <p className="mt-1 text-sm text-stone-600">We weren&apos;t sure about these. Pick the right column from the list (or “not in this file”) — everything else is already matched.</p>
        )}
        {(attention.length > 0 || showAll) && (
        <table className="data mt-3">
          <thead><tr><th>ProfitLens field</th><th>Your column</th><th>Example values</th><th>Why</th></tr></thead>
          <tbody>
            {(showAll ? ENTITIES[entity].fields : attention).map((def) => {
              const f = spec.fields.find((x) => x.field === def.key)!;
              const sug = suggestion.fields.find((x) => x.field === def.key) as FieldSuggestion | undefined;
              const unchanged = sug && sug.source === f.source && (sug.dateSource ?? null) === (f.dateSource ?? null);
              // Required groups: a single field is simply required; a group like
              // ["gross", "net"] means "at least one of these".
              const group = ENTITIES[entity].required.find((g) => g.includes(def.key));
              const labelOf = (k: string) => ENTITIES[entity].fields.find((x) => x.key === k)?.label ?? k;
              const alternatives = group?.filter((k) => k !== def.key) ?? [];
              const altMapped = alternatives.filter((k) => spec.fields.find((x) => x.field === k)?.source);
              const coveredByAlt = !f.source && altMapped.length > 0;
              const p = f.source ? profiles.get(f.source) : undefined;
              const dp = f.dateSource ? profiles.get(f.dateSource) : undefined;
              return (
                <tr key={def.key}>
                  <td className="w-48">
                    <div className="font-medium">
                      {def.label}
                      {group && !coveredByAlt && <span className="text-red-700" title={alternatives.length ? "Required — this or its alternative" : "Required"}> *</span>}
                    </div>
                    <div className="text-xs text-stone-500">{def.description}</div>
                    {group && alternatives.length > 0 && (
                      coveredByAlt ? (
                        <div className="mt-1 text-xs text-emerald-700">Not needed — {altMapped.map(labelOf).join(" / ")} is mapped</div>
                      ) : (
                        <div className={`mt-1 text-xs ${f.source ? "text-stone-500" : "text-red-700"}`}>Either this or {alternatives.map(labelOf).join(" or ")}</div>
                      )
                    )}
                  </td>
                  <td className="w-64 space-y-1">
                    <select className="input w-full" value={f.source ?? ""} onChange={(e) => setField(def.key, { source: e.target.value || null })}>
                      <option value="">— not in this file —</option>
                      {upload.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                    {def.type === "datetime" && f.source && (
                      <select className="input w-full text-xs" value={f.dateSource ?? ""} onChange={(e) => setField(def.key, { dateSource: e.target.value || null })}>
                        <option value="">Date is in the same column</option>
                        {upload.headers.filter((h) => h !== f.source).map((h) => <option key={h} value={h}>Date from “{h}”</option>)}
                      </select>
                    )}
                  </td>
                  <td className="max-w-56 text-xs text-stone-600">
                    {p ? p.samples.slice(0, 3).map((s, i) => <div key={i} className="truncate font-mono">{s}</div>) : <span className="text-stone-400">—</span>}
                    {dp && <div className="truncate font-mono text-stone-400">+ {dp.samples[0]}</div>}
                  </td>
                  <td className="text-xs text-stone-600">
                    {f.source && unchanged && sug && sug.confidence > 0 ? (
                      <>
                        <span className={`pill mr-1 ${sug.confidence >= 0.8 ? "bg-emerald-100 text-emerald-800" : sug.confidence >= 0.6 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>{Math.round(sug.confidence * 100)}%</span>
                        {sug.reason}
                      </>
                    ) : f.source ? "Set by you" : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
        <button className="mt-3 text-sm text-stone-600 underline" onClick={() => setShowAll(!showAll)}>{showAll ? "Hide the full column list" : "Advanced: see or change every column"}</button>

        {showAll && (
        <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-stone-100 pt-4 text-sm">
          <label className="flex flex-col gap-1">
            <span className="label">Dates are written</span>
            <select className="input" value={spec.dateOrder} onChange={(e) => setSpec({ dateOrder: e.target.value as MappingSpec["dateOrder"] })}>
              <option value="dmy">Day/Month/Year (UK)</option>
              <option value="mdy">Month/Day/Year (US)</option>
              <option value="ymd">Year-Month-Day</option>
            </select>
          </label>
          {entity === "sale" && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={spec.amountsIncludeVat} onChange={(e) => setSpec({ amountsIncludeVat: e.target.checked })} />
              Amounts include VAT ({Math.round(spec.vatRate * 100)}%)
            </label>
          )}
          {entity === "shift" && (
            <>
              <label className="flex flex-col gap-1">
                <span className="label">Hours column is in</span>
                <select className="input" value={spec.durationUnit} onChange={(e) => setSpec({ durationUnit: e.target.value as MappingSpec["durationUnit"] })}>
                  <option value="hours">hours</option>
                  <option value="minutes">minutes</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Employer on-costs (if only a rate)</span>
                <input className="input w-24" type="number" min={0} max={100} value={Math.round(spec.labourOncost * 100)} onChange={(e) => setSpec({ labourOncost: Math.max(0, Math.min(100, Number(e.target.value))) / 100 })} />
              </label>
            </>
          )}
        </div>
        )}
        {upload.dateOrderAmbiguous && (
          <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span>Are dates in this file written day/month (UK) or month/day (US)?</span>
            <select className="input w-auto" value={spec.dateOrder} onChange={(e) => setSpec({ dateOrder: e.target.value as MappingSpec["dateOrder"] })}>
              <option value="dmy">Day/Month (UK)</option>
              <option value="mdy">Month/Day (US)</option>
              <option value="ymd">Year-Month-Day</option>
            </select>
          </label>
        )}
        {upload.dateOrderAmbiguous && <p className="mt-2 text-xs text-amber-800">Every date in this file has a day ≤ 12, so day/month order can&apos;t be detected — check the preview dates.</p>}

        <div className="mt-4 flex items-center gap-3">
          {(!preview || !preview.ok) && <button className="btn" disabled={!!busy || missing.length > 0} onClick={() => runPreview()}>{busy === "Checking every row…" ? busy : "Check the numbers"}</button>}
          {missing.length > 0 && <span className="text-sm text-red-700">Still needed: {missing.join("; ")}</span>}
        </div>
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      </div>

      {preview && preview.ok && (
        <div className="card space-y-4">
          <h3 className="font-semibold">Does this look right?</h3>
          <ul className="space-y-1 text-base">
            {preview.sanity.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
          <p className="text-sm text-stone-600">
            {preview.imported.toLocaleString("en-GB")} of {preview.total.toLocaleString("en-GB")} rows read.
            {preview.skippedDuplicates > 0 && ` ${preview.skippedDuplicates} identical rows dropped.`}
            {preview.errorCount > 0 && ` ${preview.errorCount} rows can't be read and will be skipped.`}
          </p>
          {preview.overlap.days.length > 0 && (
            preview.overlap.askSite ? (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                <div className="font-medium">This file covers {preview.overlap.days.length} days you already have ({preview.overlap.days[0]} to {preview.overlap.days[preview.overlap.days.length - 1]}). What is it?</div>
                <label className="flex items-center gap-2"><input type="radio" checked={!otherSite} onChange={() => setOtherSite(false)} /> An updated export — use these figures for those days</label>
                <label className="flex flex-wrap items-center gap-2">
                  <input type="radio" checked={otherSite} onChange={() => setOtherSite(true)} /> Another site, kept separately:
                  <input className="input w-48" placeholder="Site name, e.g. Ancoats" value={siteName} onChange={(e) => { setSiteName(e.target.value); setOtherSite(true); }} />
                </label>
              </div>
            ) : (
              <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-700">
                {preview.overlap.days.length === 1 ? `${preview.overlap.days[0]} is` : `${preview.overlap.days.length} days (${preview.overlap.days[0]} to ${preview.overlap.days[preview.overlap.days.length - 1]}) are`} already in your history — this upload&apos;s figures will replace them, so nothing is counted twice.
              </p>
            )
          )}
          {preview.duplicateRows > 0 && (
            <label className="flex items-start gap-2 rounded-lg bg-stone-50 p-3 text-sm">
              <input type="checkbox" className="mt-1" checked={!!spec.dropDuplicates} onChange={(e) => {
                const next = { ...spec, dropDuplicates: e.target.checked };
                setSpecs({ ...specs!, [entity]: next });
                runPreview(next);
              }} />
              <span>
                {preview.duplicateRows} rows are exact copies of an earlier row. Drop them?
                <span className="block text-xs text-stone-500">Leave unticked if a receipt can list the same item twice. Tick it if you pasted two overlapping exports together.</span>
              </span>
            </label>
          )}
          {preview.errors.length > 0 && (
            <ul className="rounded-lg bg-red-50 p-3 text-xs text-red-900">
              {preview.errors.map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}
            </ul>
          )}
          <div className="overflow-x-auto">
            <table className="data text-xs">
              <thead><tr>{Object.keys(preview.sample[0] ?? {}).map((k) => <th key={k}>{k}</th>)}</tr></thead>
              <tbody>
                {preview.sample.map((r, i) => (
                  <tr key={i}>{Object.values(r).map((v, j) => <td key={j} className="whitespace-nowrap font-mono">{v === null ? "" : typeof v === "number" ? v.toFixed(2).replace(/\.00$/, "") : String(v)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-3 border-t border-stone-100 pt-4">
            <button className="btn" disabled={!!busy || preview.imported === 0 || (otherSite && !siteName.trim())} onClick={commit}>{busy === "Importing…" ? busy : "Yes, import"}</button>
            <span className="text-xs text-stone-500">We&apos;ll remember this matching: next time a file with the same columns goes straight to your insights. Wrong totals? Change a column above.</span>
          </div>
        </div>
      )}
      {preview && !preview.ok && <p className="text-sm text-red-700">Still needed: {preview.missing.join("; ")}</p>}
    </div>
  );
}
