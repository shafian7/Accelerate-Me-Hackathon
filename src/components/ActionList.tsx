"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AREA_LABELS, type Action, type ActionState } from "@/lib/actions";

const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const EFFORT: Record<Action["effort"], string> = { quick: "Quick win", medium: "A few hours", project: "Project" };

/**
 * The ranked to-do list. Done / dismissed is saved to the workspace; in a demo it only lasts
 * for this visit (nothing in a demo is saved).
 */
export function ActionList({ actions, initial, readOnly, limit }: { actions: Action[]; initial: Record<string, ActionState>; readOnly: boolean; limit?: number }) {
  const [state, setState] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [area, setArea] = useState<string>("all");

  const open = actions.filter((a) => !state[a.id]);
  const closed = actions.filter((a) => state[a.id]);
  const areas = useMemo(() => [...new Set(actions.map((a) => a.area))], [actions]);
  const shown = (area === "all" ? open : open.filter((a) => a.area === area)).slice(0, limit ?? Infinity);
  const total = open.filter((a) => a.area !== "data").reduce((s, a) => s + a.impactMonthly, 0);
  const doneWorth = closed.filter((a) => state[a.id]?.status === "done").reduce((s, a) => s + (state[a.id]?.impactAtDone ?? a.impactMonthly), 0);

  const mark = async (a: Action, status: ActionState["status"] | null) => {
    const prev = state;
    const next = { ...state };
    if (status) next[a.id] = { status, at: new Date().toISOString().slice(0, 10), impactAtDone: status === "done" ? a.impactMonthly : undefined };
    else delete next[a.id];
    setState(next);
    setErr(null);
    if (readOnly) return;
    try {
      const res = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id, status, impactMonthly: a.impactMonthly }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't save");
    } catch (e) {
      setState(prev);
      setErr(e instanceof Error ? e.message : "Couldn't save");
    }
  };

  return (
    <div className="space-y-4">
      {limit === undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <button className={`pill cursor-pointer px-3 py-1 ${area === "all" ? "bg-ink text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`} onClick={() => setArea("all")}>All ({open.length})</button>
          {areas.map((x) => {
            const n = open.filter((a) => a.area === x).length;
            if (!n) return null;
            return <button key={x} className={`pill cursor-pointer px-3 py-1 ${area === x ? "bg-ink text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`} onClick={() => setArea(x)}>{AREA_LABELS[x]} ({n})</button>;
          })}
          <span className="ml-auto text-sm text-stone-600">Worth up to <span className="font-semibold text-ink">{gbp(total)}/month</span>{doneWorth > 0 && <> · done so far: <span className="font-semibold text-emerald-800">{gbp(doneWorth)}/month</span></>}</span>
        </div>
      )}
      {readOnly && limit === undefined && <p className="text-xs text-stone-500">Demo: ticking actions off works, but isn&apos;t saved.</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}
      {shown.length === 0 && <p className="card text-sm text-stone-600">{open.length ? "Nothing in this group." : "Nothing left to do — upload this week's files to get next week's list."}</p>}
      <ol className="space-y-3">
        {shown.map((a, i) => (
          <li key={a.id} className={`card flex gap-4 ${a.area === "legal" ? "border-red-300" : ""}`}>
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${a.area === "legal" ? "bg-red-600 text-white" : a.area === "data" ? "bg-stone-100 text-stone-500" : "bg-brand text-ink"}`}>{i + 1}</div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold leading-snug">{a.title}</h3>
                {a.impactMonthly > 0 && <span className="shrink-0 text-right"><span className="text-lg font-semibold">{gbp(a.impactMonthly)}</span><span className="text-xs text-stone-500">/month</span></span>}
              </div>
              <p className="text-sm text-stone-600">{a.why}</p>
              {a.steps && a.steps.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-stone-700">{a.steps.map((s) => <li key={s}>{s}</li>)}</ul>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="pill bg-stone-100 text-stone-700">{AREA_LABELS[a.area]}</span>
                <span className={`pill ${a.confidence === "measured" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{a.confidence === "measured" ? "From your data" : "Estimate"}</span>
                <span className="pill bg-stone-100 text-stone-700">{EFFORT[a.effort]}</span>
                {a.due && <span className="pill bg-brand-soft text-ink">By {day(a.due)}</span>}
                <Link href={a.href} className="link ml-1">Evidence →</Link>
                <span className="ml-auto flex gap-2">
                  <button className="btn-ghost px-3 py-1 text-xs" onClick={() => mark(a, "dismissed")}>Not for us</button>
                  <button className="btn px-3 py-1 text-xs" onClick={() => mark(a, "done")}>Done ✓</button>
                </span>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {limit !== undefined && open.length > shown.length && <Link href="/actions" className="btn-ghost">See all {open.length} actions →</Link>}
      {limit === undefined && closed.length > 0 && (
        <div>
          <button className="text-sm text-stone-600 underline" onClick={() => setShowClosed(!showClosed)}>{showClosed ? "Hide" : "Show"} {closed.length} done or dismissed</button>
          {showClosed && (
            <ul className="mt-2 divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
              {closed.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <span className={`pill ${state[a.id]?.status === "done" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>{state[a.id]?.status === "done" ? "Done" : "Dismissed"}</span>
                  <span className="flex-1 text-stone-700">{a.title}</span>
                  <button className="text-xs underline" onClick={() => mark(a, null)}>Undo</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
