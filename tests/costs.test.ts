import { describe, expect, it } from "vitest";
import { computeInsights } from "../src/lib/analytics";
import { emptyRecords, type AnyRecord, type EntityId, type RecordsByEntity, type ShiftRecord } from "../src/lib/canonical";
import { classifyCost, isIncome, labourCost, UK_RULES } from "../src/lib/costModel";
import { execute } from "../src/lib/mapping";
import { buildPnl } from "../src/lib/pnl";
import { FIXTURES, load, SAMPLES } from "./helpers";

const shift = (start: string, hours: number, rate: number, person = "staff-a"): ShiftRecord => ({ start, end: start, hours, cost: rate * hours, rate, role: null, person, location: null });

describe("UK on-costs 2026/27", () => {
  it("employer NI, pension and holiday for one 40-hour week at the NLW", () => {
    const pay = 40 * UK_RULES.nationalLivingWage; // £508.40
    const l = labourCost([shift("2026-11-02T09:00", 40, UK_RULES.nationalLivingWage)], [], 7, { employmentAllowance: false, labourOncost: 0 });
    expect(l.wages).toBeCloseTo(pay, 2);
    expect(l.employerNi).toBeCloseTo((pay - 96) * 0.15, 2);
    expect(l.pension).toBeCloseTo((pay - 120) * 0.03, 2);
    expect(l.holiday).toBeCloseTo(pay * 0.1207, 2);
    expect(l.total).toBeCloseTo(l.wages + l.employerNi + l.pension + l.holiday, 6);
  });
  it("no NI or pension below the weekly thresholds; Employment Allowance offsets NI", () => {
    const small = labourCost([shift("2026-11-02T09:00", 7, 12.71)], [], 7, { employmentAllowance: false, labourOncost: 0 });
    expect(small.employerNi).toBe(0);
    expect(small.pension).toBe(0);
    const withEa = labourCost([shift("2026-11-02T09:00", 40, 12.71)], [], 7, { employmentAllowance: true, labourOncost: 0 });
    expect(withEa.employmentAllowance).toBeCloseTo(withEa.employerNi, 6); // £10,500 a year covers one person easily
  });
  it("flags pay below the National Living Wage", () => {
    expect(labourCost([shift("2026-11-02T09:00", 8, 11.5)], [], 7, { employmentAllowance: false, labourOncost: 0 }).belowNlw).toBe(1);
  });
});

describe("cost classification", () => {
  const cases: [string[], string | null][] = [
    [["British Gas Business"], "util-energy"],
    [["Octopus Energy"], "util-energy"],
    [["PRS FOR MUSIC"], "comp-music"],
    [["Brakes Bros Ltd"], "cogs-food"],
    [["Matthew Clark"], "cogs-drink"],
    [["Rentokil"], "ops-pest"],
    [["Wilmslow Rd Properties"], "occ-rent"],
    [["Business rates", "Manchester City Council"], "occ-rates"],
    [["Deliveroo commission"], "fee-delivery"],
    [["SumUp fees"], "fee-card"],
    [["Light & Heat"], "util-energy"],
    [["Computer Software", "Lightspeed"], "fee-software"],
    [["HMRC VAT payment"], "ignore-tax"],
    [["Transfer to savings"], "ignore-transfer"],
    [["Biffa waste collection"], "util-waste"],
    [["Funding Circle loan repayment"], "fin-loan"],
  ];
  for (const [texts, id] of cases) it(`${texts.join(" / ")} → ${id}`, () => expect(classifyCost(...texts)).toBe(id));
  it("sales accounts are income, cost of sales is not", () => {
    expect(isIncome("Sales")).toBe(true);
    expect(isIncome("Sales - Delivery")).toBe(true);
    expect(isIncome("Cost of Sales - Food")).toBe(false);
  });
});

function importAll(files: [string, string][]): RecordsByEntity {
  const data = emptyRecords();
  for (const [dir, f] of files) {
    const { csv, best, byEntity } = load(dir, f);
    (data[best as EntityId] as AnyRecord[]).push(...execute(byEntity[best].spec, csv.rows).records);
  }
  return data;
}

describe("restaurant P&L", () => {
  const data = importAll([
    [SAMPLES, "curry-house-sales-by-hour.csv"],
    [SAMPLES, "curry-house-rota.csv"],
    [SAMPLES, "curry-house-overheads.csv"],
    [SAMPLES, "curry-house-purchases.csv"],
    [FIXTURES, "deliveroo-statement.csv"],
    [FIXTURES, "bank-statement.csv"],
    [FIXTURES, "xero-account-transactions.csv"],
    [FIXTURES, "opentable-reservations.csv"],
    [FIXTURES, "cash-up-november.csv"],
  ]);
  const ins = computeInsights(data, "restaurant");
  const pnl = buildPnl(data, ins, { seats: 60, ownerHoursWeekly: 20, employmentAllowance: true });

  it("lines add up to the totals", () => {
    const by = (g: string) => pnl.lines.filter((l) => l.group === g).reduce((a, l) => a + l.monthly, 0);
    expect(pnl.totals.cogs).toBeCloseTo(by("cogs"), 0);
    expect(pnl.totals.labour).toBeCloseTo(by("labour"), 0);
    const revenue = pnl.revenue.netSales + pnl.revenue.serviceCharge - pnl.revenue.refunds;
    expect(pnl.totals.ebitda).toBeCloseTo(revenue - pnl.totals.cogs - pnl.totals.labour - pnl.totals.operatingCosts, 0);
    expect(pnl.totals.netProfit).toBeCloseTo(pnl.totals.ebitda - pnl.totals.financeCosts, 0);
    expect(pnl.totals.trueProfit).toBeCloseTo(pnl.totals.netProfit - 20 * UK_RULES.nationalLivingWage * (52 / 12), 0);
  });
  it("derives employer NI and pension from the rota", () => {
    expect(pnl.lines.find((l) => l.id === "labour-paye")?.basis).toBe("derived");
    expect(pnl.lines.some((l) => l.id === "labour-pension")).toBe(true);
  });
  it("uses the real Deliveroo take-rate, not the 30% rule of thumb", () => {
    expect(pnl.lines.find((l) => l.id === "fee-delivery")?.basis).toBe("measured");
    expect(ins.profile.deliveryCommission).toBe(0.3);
  });
  it("fills gaps from the bank and ignores lines other files cover", () => {
    expect(pnl.lines.find((l) => l.id === "occ-repairs")?.source).toBe("bank / accounts"); // only the accounts know about Rentokil (booked to R&M)
    expect(pnl.lines.filter((l) => l.id === "comp-music").every((l) => l.source === "overheads sheet")).toBe(true);
    expect(pnl.lines.filter((l) => l.id === "occ-rent").every((l) => l.source === "overheads sheet")).toBe(true);
  });
  it("shows cash shortages, no-shows and owner time", () => {
    expect(pnl.lines.find((l) => l.label === "Cash shortages")).toBeTruthy();
    expect(pnl.hidden.find((h) => h.id === "no-shows")).toBeTruthy();
    expect(pnl.hidden.find((h) => h.id === "owner-time")).toBeTruthy();
    expect(pnl.kpis.find((k) => k.id === "revpash")?.value).toBeGreaterThan(0);
  });
});

describe("mixed uploads don't double count", () => {
  const data = importAll([
    [SAMPLES, "curry-house-sales-by-hour.csv"],
    [SAMPLES, "curry-house-rota.csv"],
    [FIXTURES, "payroll-november.csv"],
    [FIXTURES, "bank-statement.csv"],
    [FIXTURES, "pnl-by-month.csv"],
  ]);
  const pnl = buildPnl(data, computeInsights(data, "restaurant"), undefined);
  it("stock cost comes from one source only", () => {
    const bases = new Set(pnl.lines.filter((l) => l.group === "cogs").map((l) => l.source));
    expect(bases.size).toBe(1);
    expect(pnl.lines.some((l) => l.group === "cogs" && l.basis === "estimated")).toBe(false);
  });
  it("a payroll file for 3 people doesn't replace the whole team's rota", () => {
    const wages = pnl.lines.find((l) => l.label === "Wages & salaries");
    expect(wages?.source).toMatch(/rota|timesheets/);
    expect(wages!.monthly).toBeGreaterThan(20000);
    expect(pnl.checks.some((c) => /payroll file shows/.test(c))).toBe(true);
  });
});
