import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { cloudMode } from "@/lib/supabase/config";

export const metadata = { title: "Sign in — ProfitLens" };

export default function LoginPage() {
  if (!cloudMode()) {
    return (
      <div className="card mx-auto max-w-md space-y-3">
        <h1 className="text-xl font-semibold">Accounts aren&apos;t switched on</h1>
        <p className="text-sm text-stone-600">This copy is running in local mode: one workspace, stored on this computer. Add the Supabase settings to <code>.env.local</code> to turn on accounts.</p>
        <Link href="/" className="btn">Go to the workspace</Link>
      </div>
    );
  }
  return (
    <div className="grid gap-10 md:grid-cols-2 md:items-start">
      <section className="space-y-4 pt-2">
        <div className="flex items-center gap-2.5 pb-4">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-800 text-sm font-bold text-white">P</span>
          <span className="font-semibold text-stone-900">ProfitLens <span className="font-normal text-stone-500">for hospitality</span></span>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">Know which hours, dishes and shifts make you money.</h1>
        <p className="text-stone-600">ProfitLens reads the exports your café, restaurant or bar already has — till, rota, supplier invoices, bills and marketing — in whatever layout they come in.</p>
        <ul className="space-y-2 text-sm text-stone-700">
          <li>✔ Profit by hour, per site — see which trading windows lose money</li>
          <li>✔ Money leaks with £/month at stake and what to do about each</li>
          <li>✔ A 14-day demand forecast trained on your own sales, weather and local events</li>
          <li>✔ A rota built from that forecast, compared with the one you run now</li>
        </ul>
        <p className="text-xs text-stone-500">Your data is private to your account. You can try everything with a demo venue first.</p>
      </section>
      <Suspense fallback={<div className="card">Loading…</div>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
