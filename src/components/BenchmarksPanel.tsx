"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { BENCHMARK_DEFS, BUSINESS_LABELS, DEFAULTS, type BenchmarkDef, type Benchmarks, type BusinessType, type Evidence } from "@/lib/benchmarks";

const EVIDENCE: Record<Evidence, { label: string; cls: string; tip: string }> = {
  sourced: { label: "Published sources agree", cls: "bg-emerald-100 text-emerald-800", tip: "Several public UK sources give a similar figure." },
  mixed: { label: "Sources vary", cls: "bg-amber-100 text-amber-800", tip: "Public sources give a range; the default is a middle value." },
  assumption: { label: "Our assumption", cls: "bg-stone-200 text-stone-700", tip: "No published benchmark found — set your own." },
};

/** Value shown in the input: percentages as whole numbers, others as-is. */
const toInput = (d: BenchmarkDef, v: number) => (d.unit === "pct" ? +(v * 100).toFixed(2) : v);
const fromInput = (d: BenchmarkDef, v: number) => (d.unit === "pct" ? v / 100 : v);
const show = (d: BenchmarkDef, v: number) => (d.unit === "pct" ? `${+(v * 100).toFixed(2)}%` : d.unit === "gbp" ? `£${v}` : `${v}`);

export default function BenchmarksPanel({ businessType, overrides }: { businessType: BusinessType; overrides: Partial<Benchmarks> }) {
  const router = useRouter();
  const defaults = DEFAULTS[businessType];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(BENCHMARK_DEFS.map((d) => [d.key, String(toInput(d, overrides[d.key] ?? defaults[d.key]))])),
  );
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const errors = Object.fromEntries(
    BENCHMARK_DEFS.map((d) => {
      const n = Number(values[d.key]);
      const v = fromInput(d, n);
      return [d.key, values[d.key] === "" || !Number.isFinite(n) || v < d.min || v > d.max ? `Between ${show(d, d.min)} and ${show(d, d.max)}` : null];
    }),
  );
  const hasErrors = Object.values(errors).some(Boolean);
  const changed = BENCHMARK_DEFS.filter((d) => fromInput(d, Number(values[d.key])) !== defaults[d.key]);

  async function send(body: unknown, okMsg: string) {
    const res = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setMsg(res.ok ? okMsg : json.error ?? "Couldn't save");
    if (res.ok) router.refresh();
  }

  function save() {
    // Only values that differ from the defaults are stored, so improved defaults still reach the owner.
    const benchmarks = Object.fromEntries(changed.map((d) => [d.key, fromInput(d, Number(values[d.key]))]));
    start(() => send({ benchmarks }, "Saved — Insights now use your values."));
  }
  function reset() {
    setValues(Object.fromEntries(BENCHMARK_DEFS.map((d) => [d.key, String(toInput(d, defaults[d.key]))])));
    start(() => send({ benchmarks: null }, "Back to the published defaults."));
  }

  return (
    <section id="benchmarks" className="card scroll-mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Benchmarks for a {BUSINESS_LABELS[businessType].toLowerCase()}</h2>
          <p className="mt-1 max-w-3xl text-sm text-stone-600">
            These numbers decide what counts as “too many staff”, “wages too high” or “rent too high”. Defaults come from public UK sources (click a row to see them). If you know your own targets, change them — every insight updates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-ghost" disabled={pending} onClick={reset}>Reset to defaults</button>
          <button className="btn" disabled={pending || hasErrors} onClick={save}>{pending ? "Saving…" : "Save my values"}</button>
        </div>
      </div>
      {msg && <p className="mt-2 text-sm text-emerald-800">{msg}</p>}

      <div className="mt-4 overflow-x-auto">
      <table className="data min-w-[760px]">
        <thead>
          <tr><th>What</th><th className="w-40">Your value</th><th>Default</th><th>What public sources say</th><th>Evidence</th></tr>
        </thead>
        <tbody>
          {BENCHMARK_DEFS.map((d) => {
            const isOpen = open === d.key;
            const custom = changed.includes(d);
            return (
              <Fragment key={d.key}>
                <tr className="cursor-pointer hover:bg-stone-50" onClick={() => setOpen(isOpen ? null : d.key)}>
                  <td className="font-medium">
                    <span className="mr-1 inline-block w-3 text-stone-400">{isOpen ? "▾" : "▸"}</span>
                    {d.label}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1">
                      {d.unit === "gbp" && <span className="text-stone-500">£</span>}
                      <input
                        className={`input w-24 ${errors[d.key] ? "border-red-500" : custom ? "border-emerald-600 bg-emerald-50" : ""}`}
                        type="number"
                        step={d.unit === "pct" ? 0.5 : 1}
                        value={values[d.key]}
                        onChange={(e) => { setValues({ ...values, [d.key]: e.target.value }); setMsg(null); }}
                        aria-label={d.label}
                      />
                      {d.unit === "pct" && <span className="text-stone-500">%</span>}
                    </div>
                    {errors[d.key] && <div className="mt-1 text-xs text-red-700">{errors[d.key]}</div>}
                  </td>
                  <td className="text-stone-600 tabular-nums">{show(d, defaults[d.key])}</td>
                  <td className="text-stone-700">{d.publishedRange}</td>
                  <td><span className={`pill whitespace-nowrap ${EVIDENCE[d.evidence].cls}`} title={EVIDENCE[d.evidence].tip}>{EVIDENCE[d.evidence].label}</span></td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={5} className="bg-stone-50 text-sm">
                      <p className="text-stone-700">{d.explanation}</p>
                      {d.sources.length > 0 ? (
                        <ul className="mt-2 space-y-1">
                          {d.sources.map((s) => (
                            <li key={s.url}><a className="text-emerald-800 underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-stone-500">No public source — this is a starting assumption for you to set.</p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="mt-3 text-xs text-stone-500">
        Sources are vendor guides, trade bodies and press reports, gathered December 2026. They are indicative, not audited — your own best weeks are the best benchmark.
      </p>
    </section>
  );
}
