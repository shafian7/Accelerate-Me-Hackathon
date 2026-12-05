"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Shown after a file imported without review, using a remembered column matching. */
export function ImportNotice({ label, datasetId, skipped, updated }: { label: string; datasetId: string; skipped: number; updated: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undo = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/undo`, { method: "POST" });
    if (!res.ok) {
      setError("Couldn't undo — try removing it from the workspace page.");
      setBusy(false);
      return;
    }
    router.push("/upload");
    router.refresh();
  };
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      ✓ {label} imported automatically — same columns as a file you confirmed before, so we used the same matching. The figures below include it.
      {skipped > 0 && <span className="text-amber-800"> {skipped} rows couldn&apos;t be read and were skipped.</span>}{" "}
      <button className="underline" disabled={busy} onClick={undo}>{busy ? "Undoing…" : "Wrong? Undo and check the columns"}</button>
      {error && <span className="ml-2 text-red-700">{error}</span>}
      {updated > 0 && <p className="mt-1">{updated} day{updated > 1 ? "s were" : " was"} already in your history and now use{updated > 1 ? "" : "s"} this upload&apos;s figures, so nothing is counted twice.</p>}
    </div>
  );
}
