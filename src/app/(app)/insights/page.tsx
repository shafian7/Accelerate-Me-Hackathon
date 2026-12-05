import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { computeInsights, DAYS, type Insights } from "@/lib/analytics";
import { ENTITIES } from "@/lib/canonical";
import { ImportNotice } from "@/components/ImportNotice";
import { loadAllRecords, overridesFor, readWorkspace } from "@/lib/store";

export const metadata = { title: "Insights — TrueMargin" };

const gbp = (n: number, dp = 0) => `${n < 0 ? "−" : ""}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (n: number | null, dp = 0) => (n === null ? "—" : `${(n * 100).toFixed(dp)}%`);

export default function InsightsPage(props: PageProps<"/insights">) {
  return (
    <Suspense fallback={<div className="card text-stone-500">Crunching the numbers…</div>}>
      <InsightsView searchParams={props.searchParams} />
    </Suspense>
  );
}

async function InsightsView({ searchParams }: { searchParams: PageProps<"/insights">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const autoEntity = sp.auto === "1" && typeof sp.imported === "string" && sp.imported in ENTITIES ? (sp.imported as keyof typeof ENTITIES) : null;
  const notice = autoEntity && typeof sp.ds === "string" ? (
    <ImportNotice label={`${(Number(sp.n) || 0).toLocaleString("en-GB")} ${ENTITIES[autoEntity].plural.toLowerCase()}`} datasetId={sp.ds} skipped={Number(sp.skipped) || 0} updated={Number(sp.updated) || 0} />
  ) : null;
  const ws = await readWorkspace();
  const ins = computeInsights(await loadAllRecords(ws.datasets), ws.settings.businessType, overridesFor(ws));
  if (!ins.hasData) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-semibold">No data yet</h1>
        <p className="text-stone-600">Import a till export (and ideally your rota) to see profit by hour.</p>
        <div className="flex gap-2"><Link className="btn" href="/upload">Import a CSV</Link><Link className="btn-ghost" href="/try/cafe" prefetch={false}>Load the demo</Link></div>
      </div>
    );
  }
  const k = ins.kpis;
  return (
    <div className="space-y-8">
      {notice}
      <div>
        <h1 className="text-2xl font-semibold">{ws.settings.businessName}</h1>
        <p className="text-sm text-stone-600">
          {ins.period.from} → {ins.period.to} ({ins.period.days} days) · benchmarks for a {ins.profile.label.toLowerCase()} (<Link href="/#benchmarks" className="underline">sources & your settings</Link>)
          {ins.cogsSource === "estimate" && ` · stock cost estimated at ${Math.round(ins.profile.cogsPct * 100)}% of sales (no item costs or supplier invoices yet)`}
          {ins.cogsSource === "purchases" && ` · stock cost from your supplier invoices (${pct(ins.cogsRate, 1)} of sales)`}
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <Tile label="Net sales (ex VAT)" value={gbp(k.netSales)} sub={`${gbp(k.avgWeeklySales)} / week`} />
        <Tile label="Profit" value={gbp(k.profit)} sub={`${pct(k.marginPct, 1)} margin`} tone={k.profit < 0 ? "bad" : "good"} />
        <Tile label="Wages" value={gbp(k.labour)} sub={`${pct(k.labourPct)} of sales · target ${Math.round(ins.profile.targetLabourPct * 100)}%`} tone={k.labourPct !== null && k.labourPct > ins.profile.targetLabourPct + 0.03 ? "bad" : undefined} />
        <Tile label={ins.cogsSource === "estimate" ? "Stock (est.)" : ins.cogsSource === "purchases" ? "Stock (invoices)" : "Stock (item costs)"} value={gbp(k.cogs)} sub={pct(k.netSales ? k.cogs / k.netSales : null) + " of sales"} />
        <Tile label="Overheads" value={gbp(k.overheads)} sub={`${gbp(ins.monthly.overheads)} / month`} />
        <Tile label="Marketing" value={gbp(k.marketing)} sub={`${gbp(ins.marketing.unmeasuredSpend)} unmeasured`} />
        <Tile label="Delivery commission" value={gbp(k.deliveryCommission)} sub={`est. ${Math.round(ins.profile.deliveryCommission * 100)}% of app sales`} />
      </section>

      <Leaks ins={ins} />
      {ins.heatmaps.map((hm) => hm.cells.length > 0 && <Heatmap key={hm.site ?? "all"} ins={ins} hm={hm} />)}
      {ins.locations.length > 1 && <Locations ins={ins} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <Overheads ins={ins} />
        <Marketing ins={ins} />
      </div>
      <Stock ins={ins} />
      <Menu ins={ins} />
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="card p-4">
      <div className="label">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tone === "bad" ? "text-red-700" : tone === "good" ? "text-emerald-800" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

function Leaks({ ins }: { ins: Insights }) {
  return (
    <section className="card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Where money is leaking</h2>
        {ins.totalLeakMonthly > 0 && <div className="text-sm">Up to <span className="text-xl font-semibold text-red-700">{gbp(ins.totalLeakMonthly)}</span> a month at stake</div>}
      </div>
      {ins.leaks.length === 0 ? (
        <p className="mt-3 text-sm text-stone-600">Nothing stands out yet. Add more data (rota, overheads, marketing) to unlock more checks.</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {ins.leaks.map((l) => (
            <li key={l.id} className={`rounded-lg border p-4 ${l.severity === "high" ? "border-red-200 bg-red-50/60" : l.severity === "medium" ? "border-amber-200 bg-amber-50/60" : "border-stone-200"}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">{l.title}</h3>
                {l.monthly > 0 && <span className="text-sm font-semibold">{l.summary ? "≈ " : ""}{gbp(l.monthly)}/month{l.summary ? " (overall)" : ""}</span>}
              </div>
              <p className="mt-1 text-sm text-stone-700">{l.detail}</p>
              <p className="mt-1 text-sm"><span className="font-medium">Do this:</span> {l.action}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Heatmap({ ins, hm }: { ins: Insights; hm: Insights["heatmaps"][number] }) {
  const { cells } = hm;
  const hours = ins.hours;
  const max = Math.max(1, ...cells.map((c) => Math.abs(c.profit)));
  const at = (d: number, h: number) => cells.find((c) => c.day === d && c.hour === h);
  const colour = (v: number) => {
    const t = Math.min(1, Math.abs(v) / max);
    const a = 0.12 + t * 0.78;
    return v < 0 ? `rgba(185, 28, 28, ${a})` : `rgba(4, 120, 87, ${a})`;
  };
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Profit by hour{hm.site ? ` — ${hm.site}` : ""}, an average week</h2>
      <p className="mt-1 text-sm text-stone-600">
        Sales minus stock, wages and a share of overheads ({gbp(hm.overheadPerHour, 2)} per open hour). Red hours cost you money. Hover a cell for details.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th />
              {hours.map((h) => <th key={h} className="px-1 font-normal text-stone-500">{String(h).padStart(2, "0")}</th>)}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((d, di) => (
              <tr key={d}>
                <th className="pr-2 text-left font-medium text-stone-600">{d}</th>
                {hours.map((h) => {
                  const c = at(di, h);
                  if (!c) return <td key={h} className="h-9 w-14 rounded bg-stone-50" />;
                  return (
                    <td key={h} className="h-9 w-14 rounded text-center font-medium text-white tabular-nums" style={{ background: colour(c.profit), color: Math.abs(c.profit) / max < 0.35 ? "#1c1b19" : "white" }}
                      title={`${d} ${String(h).padStart(2, "0")}:00\nSales ${gbp(c.sales)} · Stock ${gbp(c.cogs)} · Wages ${gbp(c.labour)} (${c.staff.toFixed(1)} staff)\nOverhead share ${gbp(c.overhead)}\nProfit ${gbp(c.profit)} · before overheads ${gbp(c.contribution)}`}>
                      {Math.round(c.profit)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-stone-500">£ profit per hour, averaged across {ins.period.weeks} weeks. An hour that is red only after overheads still pays its wages — closing it saves wages and stock, not rent.</p>
    </section>
  );
}

function Locations({ ins }: { ins: Insights }) {
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">By site</h2>
      <table className="data mt-3">
        <thead><tr><th>Site</th><th className="text-right">Sales</th><th className="text-right">Stock</th><th className="text-right">Wages</th><th className="text-right">Wages %</th><th className="text-right">Overheads</th><th className="text-right">Profit</th></tr></thead>
        <tbody>
          {ins.locations.map((l) => (
            <tr key={l.name}>
              <td className="font-medium">{l.name}</td>
              <td className="text-right tabular-nums">{gbp(l.sales)}</td>
              <td className="text-right tabular-nums">{gbp(l.cogs)}</td>
              <td className="text-right tabular-nums">{gbp(l.labour)}</td>
              <td className={`text-right tabular-nums ${l.labourPct && l.labourPct > ins.profile.targetLabourPct + 0.03 ? "text-red-700" : ""}`}>{pct(l.labourPct)}</td>
              <td className="text-right tabular-nums">{gbp(l.overheads)}</td>
              <td className={`text-right font-medium tabular-nums ${l.profit < 0 ? "text-red-700" : "text-emerald-800"}`}>{gbp(l.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-stone-500">Shared overheads (no site in your sheet) are split by each site&apos;s share of sales. Marketing and delivery commission are not split by site.</p>
    </section>
  );
}

function Overheads({ ins }: { ins: Insights }) {
  const o = ins.overheads;
  if (!o.items.length) return <LockedCard title="Overheads" text="Import a simple sheet of your bills (rent, energy, software, insurance…) to see break-even and which costs are out of line." />;
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Overheads</h2>
      <div className="mt-2 grid grid-cols-3 gap-3 text-sm">
        <div><div className="label">Per month</div><div className="text-lg font-semibold">{gbp(o.totalMonthly)}</div></div>
        <div><div className="label">Of sales</div><div className="text-lg font-semibold">{pct(o.pctSales)}</div></div>
        <div><div className="label">Break-even sales</div><div className="text-lg font-semibold">{o.breakEvenMonthlySales ? `${gbp(o.breakEvenMonthlySales)}/mo` : "—"}</div></div>
      </div>
      {o.breakEvenMonthlySales && (
        <p className="mt-2 text-xs text-stone-600">
          Each £1 of sales leaves {Math.round((o.contributionMarginPct ?? 0) * 100)}p after stock and wages, so you need {gbp(o.breakEvenMonthlySales)} a month to cover overheads and marketing. You&apos;re doing {gbp(ins.monthly.netSales)}.
        </p>
      )}
      <table className="data mt-3">
        <thead><tr><th>Cost</th><th>Paid</th><th className="text-right">Monthly</th><th className="text-right">% sales</th></tr></thead>
        <tbody>
          {o.items.map((i, n) => (
            <tr key={n}>
              <td>
                {i.category}
                <span className="block text-xs text-stone-500">{[i.supplier, i.location].filter(Boolean).join(" · ")}</span>
                {i.flag && <span className="pill mt-1 bg-amber-100 text-amber-800">{i.flag}</span>}
              </td>
              <td className="text-xs text-stone-600">{i.frequency}</td>
              <td className="text-right tabular-nums">{gbp(i.monthly)}</td>
              <td className="text-right tabular-nums">{pct(i.pctSales, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Stock({ ins }: { ins: Insights }) {
  const st = ins.stock;
  if (!st.hasData) return <LockedCard title="Stock & waste" text="Import your supplier invoices or a purchases sheet (date, supplier, item, quantity, total) — and a waste log if you keep one — to get your real food cost, waste and supplier price rises." />;
  const top = st.byCategory.slice(0, 6);
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Stock & waste</h2>
      <p className="mt-1 text-xs text-stone-600">From your purchases {st.from} → {st.to}, scaled to a month.</p>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><div className="label">Bought / month</div><div className="text-lg font-semibold">{gbp(st.boughtMonthly)}</div></div>
        <div><div className="label">Food & drink cost</div><div className={`text-lg font-semibold ${st.pctSales !== null && st.pctSales > ins.profile.cogsPct + 0.03 ? "text-red-700" : ""}`}>{pct(st.pctSales, 1)}</div><div className="text-xs text-stone-500">of sales · typical {Math.round(ins.profile.cogsPct * 100)}%</div></div>
        <div><div className="label">Waste / month</div><div className="text-lg font-semibold">{gbp(st.waste.monthly)}</div><div className="text-xs text-stone-500">{pct(st.waste.pctOfPurchases, 1)} of purchases</div></div>
        <div><div className="label">Price rises</div><div className={`text-lg font-semibold ${st.priceRises.length ? "text-red-700" : ""}`}>{st.priceRises.length ? `+${gbp(st.priceRises.reduce((a, p) => a + p.monthlyImpact, 0))}/mo` : "none"}</div></div>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <table className="data">
          <thead><tr><th>Category</th><th className="text-right">Monthly</th><th className="text-right">% sales</th></tr></thead>
          <tbody>{top.map((c) => <tr key={c.name}><td>{c.name}</td><td className="text-right tabular-nums">{gbp(c.monthly)}</td><td className="text-right tabular-nums">{pct(c.pctSales, 1)}</td></tr>)}</tbody>
        </table>
        <table className="data">
          <thead><tr><th>Supplier</th><th className="text-right">Monthly</th></tr></thead>
          <tbody>{st.bySupplier.slice(0, 6).map((c) => <tr key={c.name}><td>{c.name}</td><td className="text-right tabular-nums">{gbp(c.monthly)}</td></tr>)}</tbody>
        </table>
        <table className="data">
          <thead><tr><th>Most wasted</th><th className="text-right">Monthly</th></tr></thead>
          <tbody>{st.waste.topItems.slice(0, 6).map((w) => <tr key={w.item}><td>{w.item}</td><td className="text-right tabular-nums">{gbp(w.monthly)}</td></tr>)}</tbody>
        </table>
      </div>
      {st.priceRises.length > 0 && (
        <table className="data mt-4">
          <thead><tr><th>Supplier price rise</th><th className="text-right">Was</th><th className="text-right">Now</th><th className="text-right">Change</th><th className="text-right">Extra / month</th></tr></thead>
          <tbody>
            {st.priceRises.map((p) => (
              <tr key={p.supplier + p.item}>
                <td>{p.item}<span className="block text-xs text-stone-500">{p.supplier}{p.unit ? ` · per ${p.unit}` : ""}</span></td>
                <td className="text-right tabular-nums">{gbp(p.oldPrice, 2)}</td>
                <td className="text-right tabular-nums">{gbp(p.newPrice, 2)}</td>
                <td className="text-right tabular-nums text-red-700">+{pct(p.changePct, 1)}</td>
                <td className="text-right tabular-nums">{gbp(p.monthlyImpact)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Marketing({ ins }: { ins: Insights }) {
  const m = ins.marketing;
  if (!m.campaigns.length) {
    return <LockedCard title="Marketing" text="Import your campaign spend with the promo code each one used. TrueMargin matches the codes to till sales to show which campaigns pay for themselves." extra={m.untrackedCodes.length ? `Your till already shows ${m.untrackedCodes.length} promo codes in use.` : undefined} />;
  }
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Marketing performance</h2>
      <p className="mt-1 text-xs text-stone-600">Sales are linked to a campaign when the till recorded its promo code during the campaign (plus 7 days). Return = gross profit from those sales minus the spend.</p>
      <table className="data mt-3">
        <thead><tr><th>Campaign</th><th className="text-right">Spend</th><th className="text-right">Uses</th><th className="text-right">Sales</th><th className="text-right">Return</th></tr></thead>
        <tbody>
          {m.campaigns.map((c, i) => (
            <tr key={i}>
              <td>
                {c.campaign}
                <span className="block text-xs text-stone-500">{c.channel}{c.promoCode ? ` · ${c.promoCode}` : " · no code"}{c.costPerRedemption ? ` · ${gbp(c.costPerRedemption, 2)}/customer` : ""}</span>
              </td>
              <td className="text-right tabular-nums">{gbp(c.spend)}</td>
              <td className="text-right tabular-nums">{c.verdict === "unmeasured" ? "—" : c.redemptions}</td>
              <td className="text-right tabular-nums">{c.verdict === "unmeasured" ? "—" : gbp(c.attributedSales)}</td>
              <td className={`text-right font-medium tabular-nums ${c.verdict === "loss" ? "text-red-700" : c.verdict === "profitable" ? "text-emerald-800" : "text-stone-400"}`}>
                {c.netReturn === null ? "can't tell" : gbp(c.netReturn)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {m.untrackedCodes.length > 0 && (
        <div className="mt-4">
          <div className="label">Codes used at the till with no campaign</div>
          <ul className="mt-1 text-sm">
            {m.untrackedCodes.slice(0, 5).map((c) => <li key={c.code}><span className="font-mono">{c.code}</span> — {c.uses} uses, {gbp(c.discount)} given away</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

function Menu({ ins }: { ins: Insights }) {
  const { menu, delivery } = ins;
  const total = menu.mix.food + menu.mix.drink + menu.mix.other;
  if (!total) return null;
  const top = menu.items.slice(0, 8);
  const slow = menu.items.filter((i) => i.share < 0.02).slice(-5).reverse();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card">
        <h2 className="text-lg font-semibold">Menu</h2>
        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-stone-100">
          <div className="bg-emerald-700" style={{ width: `${(menu.mix.food / total) * 100}%` }} />
          <div className="bg-sky-600" style={{ width: `${(menu.mix.drink / total) * 100}%` }} />
        </div>
        <div className="mt-1 flex gap-4 text-xs text-stone-600">
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-700" />Food {pct(menu.mix.food / total)}</span>
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-600" />Drinks {pct(menu.mix.drink / total)}</span>
        </div>
        <table className="data mt-3">
          <thead><tr><th>Best sellers</th><th className="text-right">Sold</th><th className="text-right">Sales</th><th className="text-right">{menu.hasCosts ? "GP %" : "Share"}</th></tr></thead>
          <tbody>
            {top.map((i) => (
              <tr key={i.item}>
                <td>{i.item}<span className="ml-1 text-xs text-stone-500">{i.category}</span></td>
                <td className="text-right tabular-nums">{i.quantity.toLocaleString("en-GB")}</td>
                <td className="text-right tabular-nums">{gbp(i.sales)}</td>
                <td className="text-right tabular-nums">{menu.hasCosts ? pct(i.gpPct) : pct(i.share, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {slow.length > 0 && <p className="mt-3 text-xs text-stone-600">Slow sellers (under 2% of sales each): {slow.map((i) => i.item).join(", ")} — candidates to drop and simplify prep.</p>}
        {!menu.hasCosts && <p className="mt-2 text-xs text-stone-500">Add a cost column to your till export (or a recipe-cost sheet) to see margin per dish.</p>}
      </section>
      <section className="card">
        <h2 className="text-lg font-semibold">Delivery apps</h2>
        {delivery.sales === 0 ? (
          <p className="mt-2 text-sm text-stone-600">No delivery-app orders found. If you use Deliveroo, Uber Eats or Just Eat, map the till&apos;s order type / channel column.</p>
        ) : (
          <>
            <div className="mt-2 grid grid-cols-3 gap-3 text-sm">
              <div><div className="label">Share of sales</div><div className="text-lg font-semibold">{pct(delivery.share)}</div></div>
              <div><div className="label">Kept per £10 (app)</div><div className="text-lg font-semibold text-red-700">{gbp((delivery.gpPctAfterCommission ?? 0) * 10, 2)}</div></div>
              <div><div className="label">Kept per £10 (in-house)</div><div className="text-lg font-semibold">{gbp((delivery.gpPctInHouse ?? 0) * 10, 2)}</div></div>
            </div>
            <table className="data mt-3">
              <thead><tr><th>Platform</th><th className="text-right">Orders</th><th className="text-right">Sales</th><th className="text-right">Commission (est.)</th></tr></thead>
              <tbody>
                {delivery.platforms.map((p) => (
                  <tr key={p.name}><td>{p.name}</td><td className="text-right tabular-nums">{p.orders}</td><td className="text-right tabular-nums">{gbp(p.sales)}</td><td className="text-right tabular-nums">{gbp(p.commission)}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-stone-500">Commission estimated at {Math.round(ins.profile.deliveryCommission * 100)}% of order value; import your platform payout report for exact figures.</p>
          </>
        )}
      </section>
    </div>
  );
}

function LockedCard({ title, text, extra }: { title: string; text: string; extra?: string }) {
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-stone-600">{text}</p>
      {extra && <p className="mt-1 text-sm text-stone-600">{extra}</p>}
      <Link href="/upload" className="btn-ghost mt-3">Import a CSV</Link>
    </section>
  );
}
