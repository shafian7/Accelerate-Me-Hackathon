"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Request failed");
  return res.json();
}

export function DemoButtons({ hasData }: { hasData: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (what: "cafe" | "curry" | "reset") => {
    if (what === "reset" && !confirm("Remove all imported data, uploads and saved mappings?")) return;
    setBusy(what);
    setErr(null);
    try {
      await call(what === "reset" ? "/api/reset" : `/api/demo?set=${what}`, "POST");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn" disabled={!!busy} onClick={() => run("cafe")}>{busy === "cafe" ? "Loading…" : "Demo: café (2 sites, 6 weeks)"}</button>
      <button className="btn" disabled={!!busy} onClick={() => run("curry")}>{busy === "curry" ? "Loading 2 years of sales…" : "Demo: curry house (2 years)"}</button>
      {hasData && <button className="btn-ghost" disabled={!!busy} onClick={() => run("reset")}>{busy === "reset" ? "Clearing…" : "Clear everything"}</button>}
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
