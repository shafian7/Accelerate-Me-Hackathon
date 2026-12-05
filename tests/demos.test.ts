import { describe, expect, it } from "vitest";
import { appendFileSync } from "fs";
import { buildActions } from "../src/lib/actions";
import { computeInsights } from "../src/lib/analytics";
import { emptyRecords, type AnyRecord, type RecordsByEntity } from "../src/lib/canonical";
import { DEMOS } from "../src/lib/demo";
import { execute } from "../src/lib/mapping";
import { buildPnl } from "../src/lib/pnl";
import { load, SAMPLES } from "./helpers";

function importDemo(id: keyof typeof DEMOS): RecordsByEntity {
  const data = emptyRecords();
  for (const f of DEMOS[id].files) {
    const { csv, best, byEntity } = load(SAMPLES, f);
    (data[best] as AnyRecord[]).push(...execute(byEntity[best].spec, csv.rows).records);
  }
  return data;
}

describe("demo P&Ls add up and produce actions", () => {
  for (const id of Object.keys(DEMOS) as (keyof typeof DEMOS)[]) {
    it(id, () => {
      const data = importDemo(id);
      const ins = computeInsights(data, DEMOS[id].businessType);
      const pnl = buildPnl(data, ins, DEMOS[id].venue);
      const t = pnl.totals;
      const sum = (g: string) => pnl.lines.filter((l) => l.group === g).reduce((a, l) => a + l.monthly, 0);
      // Identities: GP = sales − COGS; EBITDA = GP − everything but finance; net = EBITDA − finance.
      expect(Math.abs(t.grossProfit - (pnl.revenue.netSales - t.cogs))).toBeLessThan(1);
      expect(Math.abs(t.cogs - sum("cogs"))).toBeLessThan(1);
      expect(Math.abs(t.netProfit - (t.ebitda - t.financeCosts))).toBeLessThan(1);
      const actions = buildActions({ data, ins, pnl, today: "2026-12-06" });
      const have = pnl.coverage.filter((c) => c.have).map((c) => c.entity);
      const report = [
        `\n[${id}] sales £${Math.round(pnl.revenue.netSales)}/mo · prime ${(100 * (t.primeCostPct ?? 0)).toFixed(1)}% · EBITDA ${(100 * (t.ebitdaPct ?? 0)).toFixed(1)}% · net £${Math.round(t.netProfit)} · true £${Math.round(t.trueProfit ?? 0)}`,
        `\n  data: ${have.join(", ")}`,
        `\n  lines: ${pnl.lines.map((l) => `${l.label} £${Math.round(l.monthly)} (${l.basis[0]})`).join("; ")}`,
        `\n  hidden: ${pnl.hidden.map((h) => `${h.label} £${Math.round(h.monthly)}`).join("; ")}`,
        `\n  kpis: ${pnl.kpis.filter((k) => k.value !== null).map((k) => `${k.id}=${k.unit === "pct" ? (k.value! * 100).toFixed(1) + "%" : Math.round(k.value! * 100) / 100}`).join(" ")}`,
        `\n  menu: ${pnl.menu.dishes.length} dishes, ${pnl.menu.dishes.filter((d) => d.quadrant).map((d) => `${d.item}:${d.quadrant}`).join(" ")}`,
        `\n  checks: ${pnl.checks.join(" | ")}`,
        `\n  unsorted: ${pnl.unsorted.map((u) => u.description).join(", ")}`,
        `\n  actions:\n   ${actions.slice(0, 14).map((a) => `£${a.impactMonthly} ${a.area}: ${a.title}`).join("\n   ")}`,
      ].join("");
      // DEMO_OUT=file npx vitest run tests/demos.test.ts → a readable summary of each demo.
      if (process.env.DEMO_OUT) appendFileSync(process.env.DEMO_OUT, report + "\n");
      expect(actions.length).toBeGreaterThan(2);
      if (id === "curry") {
        for (const e of ["sale", "shift", "cost", "purchase", "payout", "booking", "cashup", "ledger", "review", "stockcount"] as const) expect(have).toContain(e);
        expect(pnl.kpis.find((k) => k.id === "card-fee")?.value).toBeCloseTo(0.0175, 3);
      }
      if (id !== "curry") expect(pnl.menu.hasCosts).toBe(true);
    });
  }
});
