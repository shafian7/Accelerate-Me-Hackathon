"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { ENTITIES, type EntityId } from "@/lib/canonical";
import type { Upload } from "@/lib/store";
import { ReviewUpload, type Imported } from "./UploadFlow";

/**
 * Drop any number of exports at once (CSV, TSV, TXT, Excel — every sheet). Each one is read,
 * recognised and, when we're sure, imported straight away; the rest wait in a short review list.
 * Files are gzipped in the browser before sending, and very large ones are split into parts.
 */

type Status = "waiting" | "reading" | "sending" | "imported" | "review" | "held" | "skipped" | "error";

interface Item {
  key: string;
  name: string;
  /** Parts of one big file share a group and go in order. */
  group: string;
  part?: { n: number; of: number };
  bytes: Uint8Array;
  status: Status;
  entity?: EntityId;
  fit?: number;
  rows?: number;
  imported?: number;
  notes?: string[];
  upload?: Upload;
  reviewReason?: string | null;
  error?: string;
}

const ACCEPT = ".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const EXCEL_RE = /\.(xlsx|xlsm|xlsb|xls|ods)$/i;
/** Vercel caps a request at 4.5 MB; stay under it after gzip. */
const MAX_SEND = 3.6 * 1024 * 1024;
const CONCURRENCY = 2;

const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
let seq = 0;

async function gzip(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Every non-empty sheet of a workbook as its own CSV, with dates written as ISO. */
async function excelToCsvs(file: File): Promise<{ name: string; text: string }[]> {
  const XLSX = await import("xlsx");
  // No cellDates: serials stay timezone-free. Excel's default date format is US-style in SheetJS,
  // so every date-formatted cell is rewritten as ISO (2026-11-03 18:30), which can't be misread.
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellNF: true, dateNF: "yyyy-mm-dd hh:mm" });
  const out: { name: string; text: string }[] = [];
  for (const sheet of wb.SheetNames) {
    const ws = wb.Sheets[sheet];
    if (!ws) continue;
    for (const [ref, cell] of Object.entries(ws)) {
      if (ref[0] === "!" || !cell || cell.t !== "n" || typeof cell.v !== "number" || !cell.z || !XLSX.SSF.is_date(cell.z)) continue;
      const v = cell.v;
      const fmt = v < 1 ? "hh:mm" : Math.abs(v - Math.round(v)) < 1e-6 ? "yyyy-mm-dd" : "yyyy-mm-dd hh:mm";
      cell.w = XLSX.SSF.format(fmt, v);
    }
    const text = XLSX.utils.sheet_to_csv(ws, { blankrows: false, dateNF: "yyyy-mm-dd hh:mm", strip: true });
    if (text.split("\n").filter((l) => l.replace(/[,\s]/g, "")).length < 2) continue;
    out.push({ name: wb.SheetNames.length > 1 ? `${file.name} — ${sheet}` : file.name, text });
  }
  return out;
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Splits a big CSV into parts that each fit in one request. Every part repeats the lines above
 * the first data row (report title + header), found as the first line whose field count matches
 * the body's usual count.
 */
function splitCsv(text: string, parts: number): string[] {
  const lines = text.split(/\r?\n/);
  const count = (l: string) => l.split(/[,;\t|]/).length;
  const body = lines.slice(Math.min(40, lines.length - 1), Math.min(400, lines.length));
  const freq = new Map<number, number>();
  for (const l of body) freq.set(count(l), (freq.get(count(l)) ?? 0) + 1);
  const modal = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 1;
  let header = lines.findIndex((l) => count(l) === modal);
  if (header < 0 || header > 40) header = 0;
  const head = lines.slice(0, header + 1);
  const rows = lines.slice(header + 1);
  const per = Math.ceil(rows.length / parts);
  const out: string[] = [];
  for (let i = 0; i < rows.length; i += per) out.push([...head, ...rows.slice(i, i + per)].join("\n"));
  return out;
}

export default function UploadQueue() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [useAi, setUseAi] = useState(true);
  const [drag, setDrag] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(0);
  const running = useRef(0);
  const queue = useRef<Item[]>([]);
  const busyGroups = useRef(new Set<string>());
  const store = useRef<Item[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const patch = useCallback((key: string, p: Partial<Item>) => {
    store.current = store.current.map((i) => (i.key === key ? { ...i, ...p } : i));
    setItems(store.current);
  }, []);

  const send = useCallback(
    async (it: Item) => {
      patch(it.key, { status: "sending" });
      try {
        const gz = await gzip(it.bytes);
        const fd = new FormData();
        const useGz = gz && gz.length < it.bytes.length;
        fd.append("file", new Blob([(useGz ? gz : it.bytes) as BlobPart]), it.name);
        fd.append("name", it.name);
        fd.append("gzip", String(Boolean(useGz)));
        fd.append("auto", "true");
        fd.append("useAi", String(useAi));
        const res = await fetch("/api/uploads", { method: "POST", body: fd });
        const json = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
        if (!res.ok) throw new Error(json.error ?? "Upload failed");
        const u = json.upload as Upload;
        const base = { entity: u.best, fit: u.suggestions[u.best]?.fit, rows: u.rowCount, notes: [...(u.layoutNotes ?? []), ...(u.suggestions[u.best]?.notes ?? [])], upload: u };
        if (json.dataset) patch(it.key, { ...base, entity: json.dataset.entity, status: "imported", imported: json.dataset.recordCount });
        else patch(it.key, { ...base, status: "review", reviewReason: json.reviewReason ?? null });
        return !json.dataset;
      } catch (e) {
        patch(it.key, { status: "error", error: e instanceof Error ? e.message : "Upload failed" });
        return false;
      }
    },
    [patch, useAi],
  );

  const pump = useCallback(() => {
    const drain = () => {
      while (running.current < CONCURRENCY) {
        // Parts of one file go strictly one after another, so part 1's remembered layout applies to the rest.
        const i = queue.current.findIndex((q) => !busyGroups.current.has(q.group));
        if (i < 0) return;
        const [it] = queue.current.splice(i, 1);
        running.current++;
        busyGroups.current.add(it.group);
        void send(it).then((needsReview) => {
          // Later parts wait until the first part's matching is confirmed.
          if (needsReview && it.part) {
            const later = queue.current.filter((q) => q.group === it.group);
            queue.current = queue.current.filter((q) => q.group !== it.group);
            for (const l of later) patch(l.key, { status: "held" });
          }
          running.current--;
          busyGroups.current.delete(it.group);
          drain();
          if (!running.current && !queue.current.length) router.refresh();
        });
      }
    };
    drain();
  }, [send, patch, router]);

  const enqueue = useCallback(
    (next: Item[]) => {
      store.current = [...store.current, ...next];
      setItems(store.current);
      // Parts of one file go one after another so the first one's remembered layout applies to the rest.
      for (const it of next) queue.current.push(it);
      pump();
    },
    [pump],
  );

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = [...files];
      setPreparing((n) => n + list.length);
      for (const f of list) {
        try {
          const sources = EXCEL_RE.test(f.name) ? (await excelToCsvs(f)).map((s) => ({ name: s.name, bytes: new TextEncoder().encode(s.text) })) : [{ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }];
          if (!sources.length) {
            store.current = [...store.current, { key: `k${seq++}`, name: f.name, group: f.name, bytes: new Uint8Array(), status: "error", error: "No sheet in this workbook has any rows." }];
            setItems(store.current);
            continue;
          }
          const ready: Item[] = [];
          for (const s of sources) {
            const group = `g${seq++}`;
            const gz = await gzip(s.bytes);
            const size = gz?.length ?? s.bytes.length;
            if (size <= MAX_SEND) {
              ready.push({ key: `k${seq++}`, name: s.name, group, bytes: s.bytes, status: "waiting" });
              continue;
            }
            const n = Math.ceil(size / MAX_SEND) + 1;
            const chunks = splitCsv(decode(s.bytes), n);
            chunks.forEach((c, i) => ready.push({ key: `k${seq++}`, name: `${s.name} (part ${i + 1} of ${chunks.length})`, group, part: { n: i + 1, of: chunks.length }, bytes: new TextEncoder().encode(c), status: "waiting" }));
          }
          enqueue(ready);
        } catch (e) {
          store.current = [...store.current, { key: `k${seq++}`, name: f.name, group: f.name, bytes: new Uint8Array(), status: "error", error: e instanceof Error ? `Couldn't open this file: ${e.message}` : "Couldn't open this file" }];
          setItems(store.current);
        } finally {
          setPreparing((n) => n - 1);
        }
      }
    },
    [enqueue],
  );

  const onReviewed = (key: string, r: Imported | null) => {
    const it = store.current.find((i) => i.key === key);
    patch(key, r ? { status: "imported", entity: r.entity, imported: r.recordCount } : { status: "skipped" });
    setReviewing(null);
    // Now the layout is remembered: send the held parts of the same file.
    const held = store.current.filter((i) => it && i.group === it.group && i.status === "held");
    if (held.length && r) {
      for (const h of held) {
        patch(h.key, { status: "waiting" });
        queue.current.push(h);
      }
      pump();
    } else if (held.length) for (const h of held) patch(h.key, { status: "skipped" });
    router.refresh();
  };

  const counts = {
    imported: items.filter((i) => i.status === "imported").length,
    review: items.filter((i) => i.status === "review").length,
    busy: items.filter((i) => i.status === "waiting" || i.status === "sending" || i.status === "reading").length + preparing,
  };
  const current = items.find((i) => i.key === reviewing);

  return (
    <div className="space-y-6">
      <div
        className={`card flex flex-col items-center gap-3 border-2 border-dashed py-10 text-center transition-colors ${drag ? "border-ink bg-brand-soft" : "border-stone-300"}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
      >
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand text-ink" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4m0 0-4 4m4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg>
        </span>
        <div>
          <p className="text-lg font-semibold">Drop all your exports here</p>
          <p className="text-sm text-stone-600">Till, rota, payroll, invoices, stock takes, recipes, bookings, Deliveroo/Uber/card statements, bank or Xero, cash-ups, reviews… CSV or Excel, any size, as many as you like.</p>
        </div>
        <button className="btn" onClick={() => input.current?.click()}>Choose files</button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { if (e.target.files?.length) void addFiles(e.target.files); e.target.value = ""; }} />
        <label className="flex items-start gap-2 text-left text-xs text-stone-600">
          <input type="checkbox" className="mt-0.5" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
          <span>Use AI for unfamiliar layouts — only column names and up to 5 example values per column are sent to Claude, never the whole file.</span>
        </label>
      </div>

      {(items.length > 0 || preparing > 0) && (
        <div className="card space-y-3 p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
            <h2 className="font-semibold">
              {counts.busy > 0 ? `Reading ${counts.busy} file${counts.busy > 1 ? "s" : ""}…` : `${counts.imported} imported${counts.review ? ` · ${counts.review} to check` : ""}`}
            </h2>
            {counts.busy === 0 && counts.imported > 0 && (
              <span className="flex gap-2">
                <a href="/actions" className="btn-accent">See your action plan →</a>
                <a href="/pnl" className="btn-ghost">Profit &amp; loss</a>
              </span>
            )}
          </div>
          <ul className="divide-y divide-stone-100">
            {items.map((it) => <Row key={it.key} it={it} onReview={() => setReviewing(it.key)} active={reviewing === it.key} />)}
          </ul>
        </div>
      )}

      {current?.upload && (
        <div className="space-y-2" id="review">
          <p className="label">Checking: {current.name}</p>
          <ReviewUpload key={current.key} upload={current.upload} reviewReason={current.reviewReason ?? null} onDone={(r) => onReviewed(current.key, r)} onCancel={() => onReviewed(current.key, null)} />
        </div>
      )}
    </div>
  );
}

const STATUS: Record<Status, { label: string; cls: string }> = {
  waiting: { label: "Waiting", cls: "bg-stone-100 text-stone-600" },
  reading: { label: "Reading", cls: "bg-stone-100 text-stone-600" },
  sending: { label: "Reading…", cls: "bg-brand-soft text-ink" },
  imported: { label: "Imported", cls: "bg-emerald-100 text-emerald-800" },
  review: { label: "Needs a quick check", cls: "bg-amber-100 text-amber-800" },
  held: { label: "Waits for part 1", cls: "bg-stone-100 text-stone-600" },
  skipped: { label: "Skipped", cls: "bg-stone-100 text-stone-500" },
  error: { label: "Couldn't read", cls: "bg-red-100 text-red-800" },
};

function Row({ it, onReview, active }: { it: Item; onReview: () => void; active: boolean }) {
  const s = STATUS[it.status];
  return (
    <li className={`flex flex-wrap items-start gap-3 px-5 py-3 text-sm ${active ? "bg-brand-soft/60" : ""}`}>
      <span className={`pill mt-0.5 ${s.cls}`}>{s.label}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{it.name}</div>
        <div className="text-xs text-stone-500">
          {it.entity ? `${ENTITIES[it.entity].plural}${it.fit !== undefined && it.status !== "imported" ? ` · ${Math.round(it.fit * 100)}% sure` : ""}` : fmtSize(it.bytes.length)}
          {it.rows !== undefined && ` · ${it.rows.toLocaleString("en-GB")} rows`}
          {it.imported !== undefined && ` · ${it.imported.toLocaleString("en-GB")} imported`}
          {it.error && <span className="text-red-700"> · {it.error}</span>}
        </div>
        {it.notes && it.notes.length > 0 && it.status !== "imported" && <ul className="mt-1 space-y-0.5 text-xs text-stone-600">{it.notes.slice(0, 3).map((n) => <li key={n}>• {n}</li>)}</ul>}
        {it.notes && it.status === "imported" && it.notes.some((n) => /header|skipped|total|wide|converted/i.test(n)) && <div className="mt-0.5 text-xs text-stone-500">{it.notes.filter((n) => /header|skipped|total|wide|converted/i.test(n)).slice(0, 2).join(" · ")}</div>}
      </div>
      {it.status === "review" && !active && <button className="btn px-3 py-1 text-xs" onClick={() => { onReview(); setTimeout(() => document.getElementById("review")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }}>Check &amp; import</button>}
    </li>
  );
}
