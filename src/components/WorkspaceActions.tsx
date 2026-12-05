"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Request failed");
  return res.json();
}

/** Demos open the real app on a sample venue; "Clear everything" wipes the owner's own data. */
export function DemoButtons({ hasData, inDemo }: { hasData: boolean; inDemo: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const reset = async () => {
    if (!confirm("Remove all imported data, uploads and saved mappings?")) return;
    setBusy(true);
    setErr(null);
    try {
      await call("/api/reset", "POST");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link className="btn-ghost" href="/try/cafe" prefetch={false}>Demo: café (2 sites, 6 weeks)</Link>
      <Link className="btn-ghost" href="/try/curry" prefetch={false}>Demo: curry house (2 years)</Link>
      {hasData && !inDemo && <button className="btn-ghost" disabled={busy} onClick={reset}>{busy ? "Clearing…" : "Clear everything"}</button>}
      {err && <span className="text-sm text-red-700">{err}</span>}
    </div>
  );
}

export function SettingsForm({ businessType, businessName }: { businessType: string; businessName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(businessName);
  const save = (patch: Record<string, string>) => start(async () => {
    await call("/api/settings", "PUT", patch);
    router.refresh();
  });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1">
        <span className="label">Venue name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== businessName && save({ businessName: name })} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Type of venue</span>
        <select className="input" value={businessType} disabled={pending} onChange={(e) => save({ businessType: e.target.value })}>
          <option value="cafe">Café / coffee shop</option>
          <option value="restaurant">Restaurant</option>
          <option value="bar">Bar / pub</option>
          <option value="takeaway">Takeaway / delivery kitchen</option>
        </select>
      </label>
      {pending && <span className="text-xs text-stone-500">Saving…</span>}
    </div>
  );
}

export function DeleteDatasetButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button className="text-xs text-red-700 hover:underline disabled:opacity-50" disabled={pending} onClick={() => start(async () => { await call(`/api/datasets/${id}`, "DELETE"); router.refresh(); })}>
      {pending ? "Removing…" : "Remove"}
    </button>
  );
}
