import Link from "next/link";
import type { EntityId } from "@/lib/canonical";

/** Which kinds of file we have, and what each missing one would unlock. */
export function CoveragePanel({ coverage }: { coverage: { entity: EntityId; label: string; have: boolean; unlocks: string }[] }) {
  const have = coverage.filter((c) => c.have).length;
  return (
    <div className="card space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Your data: {have} of {coverage.length} kinds</h2>
        <Link href="/upload" className="link text-sm">Add files →</Link>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-brand" style={{ width: `${(have / coverage.length) * 100}%` }} /></div>
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
        {coverage.map((c) => (
          <li key={c.entity} className="flex items-start gap-2">
            <span className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${c.have ? "bg-ink text-brand" : "border border-stone-300 text-transparent"}`} aria-hidden>✓</span>
            <span>
              <span className={c.have ? "font-medium" : "text-stone-600"}>{c.label}</span>
              {!c.have && <span className="block text-xs text-stone-500">Unlocks {c.unlocks}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
