"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EVENT_LIKE, type EventLike, type OwnerEvent } from "@/lib/forecast/engine";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Request failed");
  return json;
}

const fmtChange = (c: number) => `${c >= 0 ? "+" : "−"}${Math.round(Math.abs(c) * 100)}%`;

export function PlanAhead({ start, defaultStart }: { start: string; defaultStart: string }) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="label" htmlFor="plan-start">Plan from</label>
      <input id="plan-start" type="date" className="input w-auto" defaultValue={start} onChange={(e) => e.target.value && router.push(`/forecast?start=${e.target.value}`)} />
      {start !== defaultStart && <button className="btn-ghost" onClick={() => router.push("/forecast")}>Back to next 14 days</button>}
    </div>
  );
}

interface Draft {
  name: string;
  start: string;
  end: string;
  change: string; // percent, may be blank = let history decide
  fromHour: string;
  toHour: string;
  like: EventLike | "";
  reason?: string;
}

const blank = (d: string): Draft => ({ name: "", start: d, end: d, change: "", fromHour: "", toHour: "", like: "" });

function LikeSelect({ value, onChange }: { value: EventLike | ""; onChange: (v: EventLike | "") => void }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value as EventLike | "")} aria-label="Treat like">
      <option value="">— new kind of event —</option>
      {(Object.keys(EVENT_LIKE) as EventLike[]).map((k) => <option key={k} value={k}>like past {EVENT_LIKE[k]}</option>)}
    </select>
  );
}

export function OwnerEvents({ events, today, aiAvailable }: { events: OwnerEvent[]; today: string; aiAvailable: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [form, setForm] = useState<Draft>(blank(today));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const guard = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const parse = () => guard("parse", async () => {
    const out = await call("/api/events/parse", "POST", { text });
    setDrafts(out.events.map((e: { name: string; start: string; end: string; change: number | null; fromHour: number | null; toHour: number | null; like: EventLike | null; reason: string }) => ({
      name: e.name, like: e.like ?? "", start: e.start, end: e.end, change: e.change === null ? "" : String(Math.round(e.change * 100)),
      fromHour: e.fromHour === null ? "" : String(e.fromHour), toHour: e.toHour === null ? "" : String(e.toHour), reason: e.reason,
    })));
    setNotes(out.notes ?? []);
  });

  const save = (d: Draft) => {
    const change = d.change.trim() === "" ? 0 : Number(d.change) / 100;
    if (!Number.isFinite(change)) throw new Error("Change must be a number");
    return call("/api/events", "POST", {
      name: d.name, start: d.start, end: d.end || d.start, change,
      fromHour: d.fromHour === "" ? null : Number(d.fromHour), toHour: d.toHour === "" ? null : Number(d.toHour), like: d.like || null,
    });
  };

  const saveDrafts = () => guard("save", async () => {
    for (const d of drafts) await save(d);
    setDrafts([]);
    setNotes([]);
    setText("");
    router.refresh();
  });

  const saveForm = () => guard("form", async () => {
    await save(form);
    setForm(blank(today));
    router.refresh();
  });

  const remove = (id: string) => guard(id, async () => {
    await call(`/api/events?id=${id}`, "DELETE");
    router.refresh();
  });

  const editDraft = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <div className="space-y-4">
      {aiAvailable && (
        <div>
          <label className="label" htmlFor="ev-text">Tell ProfitLens what&apos;s coming up</label>
          <textarea id="ev-text" className="input mt-1 h-20" placeholder="e.g. Eid is on Saturday, expect it to be very busy from 6pm. We're closed on the 24th for a staff party. Roadworks outside all next week." value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn mt-2" disabled={!!busy || !text.trim()} onClick={parse}>{busy === "parse" ? "Reading…" : "Turn into events"}</button>
          <p className="mt-1 text-xs text-stone-500">Claude only turns your words into dates. Leave the % blank for Eid, Diwali or a bank holiday and the model uses what actually happened on past occurrences at your venue instead of a guess.</p>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
          <div className="text-sm font-medium">Check these before saving</div>
          <table className="data mt-2">
            <thead><tr><th>Event</th><th>From</th><th>To</th><th>Use history of</th><th>Change %</th><th>Hours</th></tr></thead>
            <tbody>
              {drafts.map((d, i) => (
                <tr key={i}>
                  <td><input className="input" value={d.name} onChange={(e) => editDraft(i, { name: e.target.value })} />{d.reason && <span className="block text-xs text-stone-500">{d.reason}</span>}</td>
                  <td><input type="date" className="input" value={d.start} onChange={(e) => editDraft(i, { start: e.target.value })} /></td>
                  <td><input type="date" className="input" value={d.end} onChange={(e) => editDraft(i, { end: e.target.value })} /></td>
                  <td><LikeSelect value={d.like} onChange={(v) => editDraft(i, { like: v })} /></td>
                  <td><input className="input w-20" placeholder="auto" value={d.change} onChange={(e) => editDraft(i, { change: e.target.value })} /></td>
                  <td className="whitespace-nowrap"><input className="input inline w-14" placeholder="all" value={d.fromHour} onChange={(e) => editDraft(i, { fromHour: e.target.value })} />–<input className="input inline w-14" value={d.toHour} onChange={(e) => editDraft(i, { toHour: e.target.value })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {notes.map((n, i) => <p key={i} className="mt-1 text-xs text-amber-800">{n}</p>)}
          <div className="mt-2 flex gap-2">
            <button className="btn" disabled={!!busy} onClick={saveDrafts}>{busy === "save" ? "Saving…" : "Save to forecast"}</button>
            <button className="btn-ghost" onClick={() => setDrafts([])}>Discard</button>
          </div>
        </div>
      )}

      <details className="text-sm" open={!aiAvailable}>
        <summary className="cursor-pointer font-medium">Add an event by hand</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-6">
          <input className="input sm:col-span-2" placeholder="Name (e.g. Match day)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input type="date" className="input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end < e.target.value ? e.target.value : form.end })} />
          <input type="date" className="input" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
          <input className="input" placeholder="% change, e.g. 30 or -100" value={form.change} onChange={(e) => setForm({ ...form, change: e.target.value })} />
          <button className="btn" disabled={!!busy || !form.name.trim()} onClick={saveForm}>{busy === "form" ? "Adding…" : "Add"}</button>
        </div>
        <p className="mt-1 text-xs text-stone-500">−100 = closed. Leave % blank and pick &ldquo;like past Eid&rdquo; etc. to let your own history set the size. Optional hours:</p>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          <LikeSelect value={form.like} onChange={(v) => setForm({ ...form, like: v })} />
          <input className="input w-16" placeholder="from h" value={form.fromHour} onChange={(e) => setForm({ ...form, fromHour: e.target.value })} />–
          <input className="input w-16" placeholder="to h" value={form.toHour} onChange={(e) => setForm({ ...form, toHour: e.target.value })} />
        </div>
      </details>

      {err && <p className="text-sm text-red-700">{err}</p>}

      {events.length > 0 && (
        <table className="data">
          <thead><tr><th>Your events</th><th>Dates</th><th className="text-right">Change</th><th /></tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td>{e.name}{e.fromHour != null && <span className="ml-1 text-xs text-stone-500">{e.fromHour}:00–{e.toHour}:00</span>}</td>
                <td className="text-xs">{e.start}{e.end !== e.start ? ` → ${e.end}` : ""}</td>
                <td className="text-right tabular-nums">{e.like && !e.change ? `like past ${EVENT_LIKE[e.like]}` : e.change === 0 ? "note only" : fmtChange(e.change)}{e.like && e.change ? ` + like ${EVENT_LIKE[e.like]}` : ""}</td>
                <td className="text-right"><button className="text-xs text-red-700 underline" disabled={!!busy} onClick={() => remove(e.id)}>remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
