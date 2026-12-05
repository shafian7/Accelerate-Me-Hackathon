import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import UploadQueue from "@/components/UploadQueue";
import { LOCKED_MESSAGE, uploadAccess } from "@/lib/entitlements";
import { PLANS, priceLabel } from "@/lib/plans";

export const metadata = { title: "Import data — TrueMargin" };

export default function UploadPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Import your data</h1>
        <p className="mt-1 max-w-2xl text-stone-600">
          Drop every export you have, in any layout: CSV or Excel, report titles, totals rows and weekly grids included. We recognise each file, import the ones we are sure about straight away, and ask you to check the rest before anything is saved.
        </p>
      </div>
      <Suspense fallback={<div className="card h-48 animate-pulse" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

async function Gate() {
  await connection();
  const access = await uploadAccess();
  if (access.allowed) return <UploadQueue />;
  const to = access.reason === "demo" ? "/try/exit?to=/pricing" : "/pricing";
  return (
    <section className="overflow-hidden rounded-3xl bg-ink text-white">
      <div className="grid gap-8 p-8 md:grid-cols-[1.2fr_1fr] md:p-10">
        <div>
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand text-ink" aria-hidden>
            <svg viewBox="0 0 20 20" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8}><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 6 0v3" /></svg>
          </span>
          <h2 className="mt-5 text-3xl font-semibold tracking-tight">Unlock uploads for your venue</h2>
          <p className="mt-3 max-w-md text-stone-300">{LOCKED_MESSAGE[access.reason!]}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href={to} className="btn-accent px-6 py-3 text-base">Start finding margins →</a>
            {access.reason === "demo" && <Link href="/workspace" className="inline-flex items-center px-2 text-sm text-stone-300 underline underline-offset-4 hover:text-white">Keep exploring the demo</Link>}
          </div>
        </div>
        <ul className="space-y-3 self-center">
          {(["report", "starter", "pro"] as const).map((id) => (
            <li key={id} className="flex items-center justify-between rounded-xl bg-white/5 px-4 py-3">
              <span><span className="font-semibold">{PLANS[id].name}</span><span className="block text-xs text-stone-400">{PLANS[id].tagline}</span></span>
              <span className="text-right text-sm"><span className="font-semibold text-brand">{priceLabel(PLANS[id].price)}</span><span className="block text-xs text-stone-400">{PLANS[id].cadence}</span></span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
