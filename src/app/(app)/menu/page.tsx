import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadPnl } from "@/lib/foundry";
import { gbp, pct } from "@/lib/format";
import type { MenuDish, Quadrant } from "@/lib/menu";

export const metadata = { title: "Menu — ProfitLens" };

export default function MenuPage() {
  return (
    <Suspense fallback={<div className="card text-stone-500">Costing your menu…</div>}>
      <MenuView />
    </Suspense>
  );
}

const Q: Record<Quadrant, { label: string; plain: string; move: string; cls: string }> = {
  star: { label: "Stars", plain: "Popular and profitable", move: "Keep them prominent, keep portions consistent, nudge the price.", cls: "border-ink bg-brand" },
  plowhorse: { label: "Workhorses", plain: "Popular, low margin", move: "Reprice a little, trim the portion or swap a costly ingredient.", cls: "border-stone-300 bg-brand-soft" },
  puzzle: { label: "Hidden gems", plain: "Profitable, rarely ordered", move: "Move up the menu, rename, have staff recommend them.", cls: "border-stone-300 bg-white" },
  dog: { label: "Cut candidates", plain: "Rarely ordered, low margin", move: "Remove or rework — they cost prep time, stock and menu space.", cls: "border-stone-200 bg-stone-100" },
};
const ORDER: Quadrant[] = ["plowhorse", "star", "dog", "puzzle"];

async function MenuView() {
  await connection();
  const { ws, pnl } = await loadPnl();
  const m = pnl.menu;
  if (!m.dishes.length) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-semibold">No dishes yet</h1>
        <p className="text-stone-600">Menu engineering needs a till export with item names. Add a recipe or dish-costing sheet to see profit per dish.</p>
        <div className="flex gap-2"><Link className="btn" href="/upload">Import files</Link><Link className="btn-ghost" href="/try/restaurant" prefetch={false}>See a demo</Link></div>
      </div>
    );
  }
  const sections = [...new Set(m.dishes.map((d) => d.category ?? "Menu"))];
  const uplift = m.dishes.reduce((a, d) => a + (d.upliftMonthly ?? 0), 0);
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">Menu engineering</p>
          <h1 className="text-2xl font-semibold tracking-tight">{ws.settings.businessName}</h1>
          <p className="max-w-2xl text-sm text-stone-600">
            Every dish sorted by how often it sells and how much it earns, within its own menu section. Target gross margin {pct(m.targetGpPct)} for food.
            {m.theoretical && ` Your recipes say the food sold should have cost ${gbp(m.theoretical.cost)} a month (covers ${pct(m.theoretical.coverage)} of sales).`}
          </p>
        </div>
        {uplift > 0 && <div className="text-right"><div className="label">Repricing worth</div><div className="text-2xl font-semibold">{gbp(uplift)}<span className="text-sm text-stone-500">/month</span></div><div className="text-xs text-stone-500">if sales hold · rises capped at 10%</div></div>}
      </section>

      {!m.hasCosts && (
        <p className="card border-amber-300 bg-amber-50/60 text-sm">No dish costs yet, so only popularity is shown. Upload your recipe or dish-costing sheet (or a till export with item costs) to see the margin on every dish.</p>
      )}

      {m.hasCosts && (
        <section className="grid gap-3 md:grid-cols-2">
          {ORDER.map((q) => {
            const ds = m.dishes.filter((d) => d.quadrant === q);
            return (
              <div key={q} className={`rounded-2xl border p-4 ${Q[q].cls}`}>
                <div className="flex items-baseline justify-between">
                  <h2 className="font-semibold">{Q[q].label} <span className="font-normal text-stone-600">· {Q[q].plain}</span></h2>
                  <span className="text-sm font-semibold">{ds.length}</span>
                </div>
                <p className="mt-1 text-xs text-stone-700">{Q[q].move}</p>
                <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  {ds.slice(0, 14).map((d) => <li key={d.item} className="rounded-full bg-white/80 px-2 py-0.5 ring-1 ring-black/10">{d.item}</li>)}
                  {ds.length > 14 && <li className="px-1 py-0.5 text-stone-600">+{ds.length - 14} more</li>}
                </ul>
              </div>
            );
          })}
          <p className="text-xs text-stone-500 md:col-span-2">Popular = sells at least 70% of an equal share in its section. Profitable = earns at least the section&apos;s average gross profit per dish (Kasavana &amp; Smith menu engineering).</p>
        </section>
      )}

      {sections.map((s) => {
        const ds = m.dishes.filter((d) => (d.category ?? "Menu") === s);
        return (
          <section key={s} className="card overflow-x-auto p-0">
            <h2 className="px-5 pt-4 font-semibold">{s} <span className="font-normal text-stone-500">· {ds.length} dishes</span></h2>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                  <th className="px-5 py-2 font-medium">Dish</th>
                  <th className="px-3 py-2 text-right font-medium">Sold / mo</th>
                  <th className="px-3 py-2 text-right font-medium">Price inc VAT</th>
                  <th className="px-3 py-2 text-right font-medium">Cost</th>
                  <th className="px-3 py-2 text-right font-medium">GP</th>
                  <th className="px-3 py-2 text-right font-medium">GP / mo</th>
                  <th className="px-5 py-2 font-medium">Do this</th>
                </tr>
              </thead>
              <tbody>{ds.map((d) => <DishRow key={d.item} d={d} />)}</tbody>
            </table>
          </section>
        );
      })}

      {m.unmatchedRecipes.length > 0 && (
        <p className="text-sm text-stone-600">Recipes not found on the till (different name, or not sold in this period): {m.unmatchedRecipes.slice(0, 15).join(", ")}{m.unmatchedRecipes.length > 15 && "…"}</p>
      )}
    </div>
  );
}

function DishRow({ d }: { d: MenuDish }) {
  const low = d.gpPct !== null && d.gpPct < 0.6;
  return (
    <tr className="border-b border-stone-100 align-top">
      <td className="px-5 py-2">
        <span className="font-medium">{d.item}</span>
        {d.quadrant && <span className={`pill ml-2 ${d.quadrant === "star" ? "bg-brand text-ink" : d.quadrant === "dog" ? "bg-stone-200 text-stone-600" : "bg-stone-100 text-stone-700"}`}>{Q[d.quadrant].label.replace(/s$/, "")}</span>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{Math.round(d.soldMonthly).toLocaleString("en-GB")}</td>
      <td className="px-3 py-2 text-right tabular-nums">{d.price !== null ? `£${(d.price * 1.2).toFixed(2)}` : "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums text-stone-600">{d.cost !== null ? `£${d.cost.toFixed(2)}` : "—"}{d.costSource === "till" && <span className="block text-[10px] text-stone-400">till</span>}</td>
      <td className={`px-3 py-2 text-right tabular-nums ${low ? "font-semibold text-red-700" : ""}`}>{pct(d.gpPct)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{d.gpMonthly !== null ? gbp(d.gpMonthly) : "—"}</td>
      <td className="px-5 py-2 text-stone-700">
        {d.suggestedPrice ? <span className="font-medium">£{d.suggestedPrice.toFixed(2)}</span> : null}
        {d.suggestedPrice && d.upliftMonthly ? <span className="text-xs text-stone-500"> (+{gbp(d.upliftMonthly)}/mo) </span> : null}
        {d.action && <span className="block text-xs">{d.action}</span>}
      </td>
    </tr>
  );
}
