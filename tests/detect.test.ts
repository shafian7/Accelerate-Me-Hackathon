import { describe, expect, it } from "vitest";
import type { EntityId } from "../src/lib/canonical";
import { checkRequired, execute } from "../src/lib/mapping";
import { FIXTURES, load, SAMPLES } from "./helpers";

const CASES: [dir: string, file: string, entity: EntityId, minRows: number][] = [
  [SAMPLES, "cafe-purchases.csv", "purchase", 10],
  [SAMPLES, "curry-house-overheads.csv", "cost", 5],
  [SAMPLES, "curry-house-purchases.csv", "purchase", 10],
  [SAMPLES, "curry-house-rota.csv", "shift", 10],
  [SAMPLES, "curry-house-sales-by-hour.csv", "sale", 100],
  [SAMPLES, "deputy-timesheets.csv", "shift", 10],
  [SAMPLES, "marketing.csv", "marketing", 2],
  [SAMPLES, "messy-restaurant-till.csv", "sale", 10],
  [SAMPLES, "overheads.csv", "cost", 5],
  [SAMPLES, "square-item-sales.csv", "sale", 100],
  [SAMPLES, "curry-house-deliveroo-statement.csv", "payout", 1000],
  [SAMPLES, "curry-house-card-settlements.csv", "payout", 50],
  [SAMPLES, "curry-house-bookings.csv", "booking", 1000],
  [SAMPLES, "curry-house-cash-up.csv", "cashup", 50],
  [SAMPLES, "curry-house-bank-statement.csv", "ledger", 40],
  [SAMPLES, "curry-house-reviews.csv", "review", 50],
  [SAMPLES, "curry-house-stock-take.csv", "stockcount", 28],
  [SAMPLES, "cafe-recipe-costings.csv", "recipe", 16],
  [SAMPLES, "trattoria-recipe-costings.csv", "recipe", 28],
  [FIXTURES, "deliveroo-statement.csv", "payout", 5],
  [FIXTURES, "opentable-reservations.csv", "booking", 6],
  [FIXTURES, "recipe-costings.csv", "recipe", 8],
  [FIXTURES, "stock-take-november.csv", "stockcount", 5],
  [FIXTURES, "payroll-november.csv", "payroll", 3],
  [FIXTURES, "cash-up-november.csv", "cashup", 4],
  [FIXTURES, "bank-statement.csv", "ledger", 6],
  [FIXTURES, "xero-account-transactions.csv", "ledger", 5],
  [FIXTURES, "google-reviews.csv", "review", 4],
  [FIXTURES, "weekly-rota-wide.csv", "shift", 17],
  [FIXTURES, "pnl-by-month.csv", "ledger", 12],
  [FIXTURES, "tevalis-sales-by-day.csv", "sale", 3],
];


describe("file type detection", () => {
  for (const [dir, file, entity, minRows] of CASES) {
    it(`${file} → ${entity}`, () => {
      const { csv, best, byEntity } = load(dir, file);
      const top = Object.entries(byEntity).sort((a, b) => b[1].fit - a[1].fit).slice(0, 3).map(([e, s]) => `${e}:${s.fit}`).join(" ");
      expect(best, `ranked: ${top}`).toBe(entity);
      const spec = byEntity[entity].spec;
      expect(checkRequired(spec)).toEqual([]);
      const res = execute(spec, csv.rows);
      expect(res.errors.length, JSON.stringify(res.errors.slice(0, 3))).toBeLessThanOrEqual(Math.floor(csv.rows.length * 0.02));
      expect(res.records.length).toBeGreaterThanOrEqual(minRows);
    });
  }
});

describe("messy layouts", () => {
  it("skips titles and totals, reads decimal commas", () => {
    const { layout, csv, byEntity } = load(FIXTURES, "tevalis-sales-by-day.csv");
    expect(csv.rows.length).toBe(3);
    expect(layout.notes.join(" ")).toMatch(/title/);
    const recs = execute(byEntity.sale.spec, csv.rows).records as { net: number; covers?: number | null }[];
    expect(recs.reduce((a, r) => a + r.net, 0)).toBeCloseTo(4546.6, 1);
    expect(recs[0].covers).toBe(84);
  });
  it("unpivots a weekly rota using the week-commencing date", () => {
    const { csv, byEntity } = load(FIXTURES, "weekly-rota-wide.csv");
    const recs = execute(byEntity.shift.spec, csv.rows).records as { start: string; end: string; planned?: boolean }[];
    expect(byEntity.shift.spec.shiftKind).toBe("planned");
    expect(recs.find((r) => r.start.startsWith("2026-11-10T16:00"))).toBeTruthy(); // Tue
    expect(recs.some((r) => r.start.startsWith("2026-11-09"))).toBe(true); // Mon
    expect(recs.every((r) => r.planned)).toBe(true);
  });
  it("unpivots a P&L by month and drops the total column/row", () => {
    const { csv } = load(FIXTURES, "pnl-by-month.csv");
    expect(csv.headers).toEqual(["Account", "Date", "Amount"]);
    expect(csv.rows.length).toBe(15);
  });
  it("bank statement signs: money out positive", () => {
    const { csv, byEntity } = load(FIXTURES, "bank-statement.csv");
    const recs = execute(byEntity.ledger.spec, csv.rows).records as { description: string; amount: number }[];
    expect(recs.find((r) => /BRITISH GAS/.test(r.description))!.amount).toBeCloseTo(412.5);
    expect(recs.find((r) => /DELIVEROO/.test(r.description))!.amount).toBeCloseTo(-1204.33);
  });
});
