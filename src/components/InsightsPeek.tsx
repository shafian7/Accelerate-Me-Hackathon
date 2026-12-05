"use client";

import Link from "next/link";
import { useRef, useState } from "react";

interface Summary {
  hasData: boolean;
  week?: { start: string; end: string } | null;
  sales?: { value: number; change: number | null };
  wagesPct?: { value: number | null; change: number | null };
  profit?: { value: number | null; change: number | null };
  leaking?: { monthly: number; top: string | null };
}

const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n)).toLocaleString("en-GB")}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "▲ 4% vs prev. week", coloured by whether the move is good for the business. */
function Change({ v, unit, upIsGood }: { v: number | null | undefined; unit: "%" | "pts"; upIsGood: boolean }) {
  if (v === null || v === undefined || !isFinite(v)) return <span className="text-stone-400">—</span>;
  const shown = unit === "%" ? `${Math.abs(Math.round(v * 100))}%` : `${Math.abs(v * 100).toFixed(1)} pts`;
  if (shown === "0%" || shown === "0.0 pts") return <span className="text-stone-500">no change</span>;
  const good = v > 0 === upIsGood;
  return (
    <span className={good ? "text-emerald-700" : "text-red-700"}>
      {v > 0 ? "▲" : "▼"} {shown}
    </span>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-md bg-stone-50 px-3 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums text-stone-900">{value}</div>
      <div className="text-xs tabular-nums">{children}</div>
    </div>
  );
}

function Panel({ s }: { s: Summary | null | "error" }) {
  if (s === null)
    return (
      <div className="grid grid-cols-2 gap-2" aria-busy>
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-[74px] animate-pulse rounded-md bg-stone-100" />)}
      </div>
    );
  if (s === "error") return <p className="text-sm text-stone-600">Couldn&apos;t load your figures. Open Insights to see them.</p>;
  if (!s.hasData)
    return (
      <p className="text-sm text-stone-600">
        No data yet. <Link href="/upload" className="font-medium text-emerald-800 underline">Import a file</Link> or load a demo to see your numbers here.
      </p>
    );
  return (
    <>
      <p className="mb-2 text-xs text-stone-500">{s.week ? `Last full week · ${day(s.week.start)} – ${day(s.week.end)} · vs the week before` : "Average week so far"}</p>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Sales" value={gbp(s.sales!.value)}><Change v={s.sales!.change} unit="%" upIsGood /></Stat>
        <Stat label="Wages %" value={s.wagesPct!.value === null ? "—" : `${Math.round(s.wagesPct!.value * 100)}%`}>
          {s.wagesPct!.value === null ? <span className="text-stone-500">add your rota</span> : <Change v={s.wagesPct!.change} unit="pts" upIsGood={false} />}
        </Stat>
        <Stat label="Est. profit" value={s.profit!.value === null ? "—" : gbp(s.profit!.value)}>
          {s.profit!.value === null ? <span className="text-stone-500">add your rota</span> : <Change v={s.profit!.change} unit="%" upIsGood />}
        </Stat>
        <Stat label="Leaking" value={`${gbp(s.leaking!.monthly)}/mo`}><span className="text-stone-500">money at stake</span></Stat>
      </div>
      {s.leaking!.top && <p className="mt-2 line-clamp-2 text-xs text-stone-600"><span className="font-medium text-stone-800">Biggest leak:</span> {s.leaking!.top}</p>}
    </>
  );
}

/**
 * Wraps the "Insights" menu item: hovering (or keyboard focus) opens a card with the four
 * headline figures, fetched on first hover and refreshed at most every 30 seconds.
 */
export function InsightsPeek({ children }: { children: React.ReactNode }) {
  const [summary, setSummary] = useState<Summary | null | "error">(null);
  const fetchedAt = useRef(0);
  const load = () => {
    // Fetch on first hover, then at most every 30s so new uploads show up without hammering the server.
    if (Date.now() - fetchedAt.current < 30_000) return;
    fetchedAt.current = Date.now();
    fetch("/api/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setSummary)
      .catch(() => setSummary("error"));
  };

  return (
    <div className="group/peek relative" onMouseEnter={load} onFocus={load}>
      {children}
      {/* pl-3 is an invisible bridge so the pointer can travel from the menu item into the card */}
      <div className="invisible absolute top-0 left-full z-30 pl-3 opacity-0 transition-opacity duration-150 group-hover/peek:visible group-hover/peek:opacity-100 group-focus-within/peek:visible group-focus-within/peek:opacity-100">
        <div className="w-80 rounded-xl border border-stone-200 bg-white p-4 shadow-lg" role="region" aria-label="Your headline figures">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-sm font-semibold text-stone-900">Your numbers at a glance</span>
            <Link href="/insights" className="text-xs font-medium text-emerald-800 hover:underline">Open Insights →</Link>
          </div>
          <Panel s={summary} />
        </div>
      </div>
    </div>
  );
}
