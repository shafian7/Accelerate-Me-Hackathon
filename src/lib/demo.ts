import { promises as fs } from "fs";
import path from "path";
import { computeInsights, type Insights } from "./analytics";
import { resolveBenchmarks, type BusinessType } from "./benchmarks";
import { emptyRecords, ENTITIES, type AnyRecord, type EntityId, type RecordsByEntity } from "./canonical";
import { parseCsv } from "./csv";
import { forecastDemand, type ForecastResult } from "./forecast/engine";
import { planStaffing, type StaffingPlan } from "./forecast/staffing";
import { execute } from "./mapping";
import { compareLatestWeek, todayUk, weeklyFigures, type WeekComparison } from "./status";
import { suggestAll } from "./suggest";
import { BUILT_IN_TEMPLATES, matchTemplate } from "./templates";
import { fromTemplate } from "./fromTemplate";
import { dayOf, seriesKeyFor } from "./history";
import { normaliseLayout } from "./layout";
import type { VenueProfile } from "./venue";
import type { Dataset, Workspace } from "./store";
import { getWeather } from "./weather";

/**
 * Public demos: the sample exports run through the same reading, analysis and forecasting
 * code a customer's files go through, entirely in memory — nothing is stored and no
 * account is needed.
 */
export const DEMOS = {
  cafe: {
    name: "Northern Quarter Coffee Co.",
    kind: "Café · 2 sites · 6 weeks",
    businessType: "cafe" as BusinessType,
    blurb: "A two-site Manchester café with a Square till, Deputy rota, supplier invoices, bills and a few marketing campaigns.",
    shows: ["Profit by hour and by site", "Overstaffed shifts", "Discounts and campaigns that don't pay"],
    files: ["square-item-sales.csv", "deputy-timesheets.csv", "overheads.csv", "marketing.csv", "cafe-purchases.csv", "cafe-recipe-costings.csv"],
    venue: { postcode: "M4 1HQ", lat: 53.4839, lon: -2.2365, nation: "england", district: "Manchester", seats: 38, ownerHoursWeekly: 45, employmentAllowance: true, studentArea: true, hours: [0, 1, 2, 3, 4, 5, 6].map((d) => (d < 5 ? { open: "07:00", close: "17:00" } : { open: "08:00", close: "17:00" })) } as VenueProfile,
  },
  curry: {
    name: "Rusholme Curry House",
    kind: "Restaurant · 23 months of sales",
    businessType: "restaurant" as BusinessType,
    blurb: "A busy curry house selling in-house and through delivery apps: two years of hourly sales plus its rota, invoices, Deliveroo and card statements, bookings, cash-ups, bank statement, reviews and stock takes.",
    shows: ["A full profit & loss with every hidden cost", "This week's action plan, ranked by £", "14-day forecast with weather, holidays and events"],
    files: ["curry-house-sales-by-hour.csv", "curry-house-rota.csv", "curry-house-overheads.csv", "curry-house-purchases.csv", "curry-house-deliveroo-statement.csv", "curry-house-card-settlements.csv", "curry-house-bookings.csv", "curry-house-cash-up.csv", "curry-house-bank-statement.csv", "curry-house-reviews.csv", "curry-house-stock-take.csv"],
    venue: { postcode: "M14 5TQ", lat: 53.4532, lon: -2.2241, nation: "england", district: "Manchester", seats: 70, ownerHoursWeekly: 55, employmentAllowance: true, studentArea: true, hours: [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: "12:00", close: "23:00" })) } as VenueProfile,
  },
  restaurant: {
    name: "Unknown restaurant till",
    kind: "Messy export · unfamiliar layout",
    businessType: "restaurant" as BusinessType,
    blurb: "A till export with odd column names and mixed formats — the kind of file most tools reject.",
    shows: ["Reading an unfamiliar layout automatically", "Menu engineering from a recipe sheet", "What to upload next"],
    files: ["messy-restaurant-till.csv", "trattoria-recipe-costings.csv"],
    venue: { postcode: "M3 3AQ", lat: 53.4808, lon: -2.2509, nation: "england", district: "Manchester", seats: 54, employmentAllowance: true, studentArea: false, hours: [null, 1, 2, 3, 4, 5, 6].map((d) => (d === null ? null : { open: "17:00", close: "23:00" })) } as VenueProfile,
  },
} as const;

export type DemoId = keyof typeof DEMOS;
/** Cookie that puts a visitor in a read-only demo workspace (see /try/[id]). */
export const DEMO_COOKIE = "pl_demo";
export const isDemo = (s: string): s is DemoId => Object.hasOwn(DEMOS, s);

export interface DemoFile {
  filename: string;
  entity: EntityId;
  label: string;
  rows: number;
  errors: number;
  method: string;
  matched: { field: string; column: string }[];
}

export interface DemoResult {
  id: DemoId;
  /** The demo as a read-only workspace, so the real app pages can run on it. */
  workspace: Workspace;
  records: Map<string, AnyRecord[]>;
  files: DemoFile[];
  insights: Insights;
  cmp: WeekComparison | null;
  forecast: ForecastResult;
  staffing: StaffingPlan | null;
}

async function readSample(f: string) {
  const local = path.join(process.cwd(), "public", "samples", f);
  const text = await fs.readFile(local, "utf8").catch(() => null);
  if (text !== null) return text;
  const base = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  if (!base) throw new Error(`Sample ${f} not found`);
  const r = await fetch(`${base}/samples/${f}`);
  if (!r.ok) throw new Error(`Sample ${f} not available`);
  return r.text();
}

async function build(id: DemoId): Promise<DemoResult> {
  const demo = DEMOS[id];
  const data: RecordsByEntity = emptyRecords();
  const files: DemoFile[] = [];
  const datasets: Dataset[] = [];
  const records = new Map<string, AnyRecord[]>();
  for (const [i, f] of demo.files.entries()) {
    const layout = normaliseLayout(await readSample(f));
    const csv = parseCsv(layout.text);
    const { best, byEntity } = suggestAll(csv, f, layout.hint);
    const t = matchTemplate(csv.headers, BUILT_IN_TEMPLATES);
    const s = t ? fromTemplate(t.template, csv.dateOrderAmbiguous ? undefined : csv.dateOrder) : byEntity[best];
    const res = execute(s.spec, csv.rows);
    (data[s.entity] as AnyRecord[]).push(...res.records);
    const dsId = `demo-${id}-${i}`;
    records.set(dsId, res.records);
    const days = res.records.map((r) => dayOf(s.entity, r)).filter((x): x is string => !!x).sort();
    datasets.push({
      id: dsId,
      uploadId: dsId,
      filename: f,
      entity: s.entity,
      spec: s.spec,
      importedAt: "2026-11-30T09:00:00.000Z",
      recordCount: res.records.length,
      errorCount: res.errors.length,
      errorsSample: res.errors.slice(0, 20),
      skippedDuplicates: res.skippedDuplicates,
      method: s.method,
      templateName: s.templateName ?? `${f.replace(/\.[^.]+$/, "")} layout`,
      seriesKey: seriesKeyFor(s.entity, csv.headers),
      site: null,
      from: days[0] ?? null,
      to: days.at(-1) ?? null,
    });
    files.push({
      filename: f,
      entity: s.entity,
      label: ENTITIES[s.entity].plural,
      rows: csv.rows.length,
      errors: res.errors.length,
      method: s.method === "template" ? `Recognised as ${s.templateName}` : "Matched by ProfitLens rules",
      matched: s.spec.fields.filter((x) => x.source).map((x) => ({ field: ENTITIES[s.entity].fields.find((d) => d.key === x.field)?.label ?? x.field, column: x.source! })),
    });
  }
  const insights = computeInsights(data, demo.businessType);
  const cmp = insights.hasData ? compareLatestWeek(weeklyFigures(data, insights)) : null;
  const dates = data.sale.map((s) => s.occurredAt.slice(0, 10)).sort();
  const last = dates.at(-1)!;
  // Forecast the week right after the demo's data, as the owner would have seen it then.
  const start = new Date(Date.parse(`${last}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${start}T00:00:00Z`) + 15 * 86400000).toISOString().slice(0, 10);
  const weather = dates.length ? await getWeather(dates[0], end < todayUk() ? end : todayUk()).catch(() => ({ data: {}, note: null })) : { data: {}, note: null };
  const forecast = forecastDemand(data.sale, weather.data, [], weather.note, start);
  const bench = resolveBenchmarks(demo.businessType);
  const staffing = forecast.ok ? planStaffing(forecast.days, data.shift, bench.targetSplh, bench.minStaff) : null;
  const workspace: Workspace = {
    settings: { businessType: demo.businessType, businessName: demo.name, benchmarkOverrides: {}, ownerEvents: [], venue: demo.venue },
    uploads: [],
    datasets,
    templates: [],
    billing: null,
  };
  return { id, workspace, records, files, insights, cmp, forecast, staffing };
}

// Samples never change, so each demo is computed once per server instance.
const cache = new Map<DemoId, Promise<DemoResult>>();
export function loadDemo(id: DemoId) {
  if (!cache.has(id)) cache.set(id, build(id).catch((e) => (cache.delete(id), Promise.reject(e))));
  return cache.get(id)!;
}
