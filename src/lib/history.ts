import { createHash } from "crypto";
import { emptyRecords, type AnyRecord, type BookingRecord, type EntityId, type MarketingRecord, type PayrollRecord, type RecordsByEntity, type SaleRecord, type ShiftRecord } from "./canonical";
import type { Dataset } from "./store";
import { normHeader } from "./templates";

/**
 * Weekly uploads become one continuous history per "series" (same kind of data, same
 * export layout, same site). Within a series the newest upload wins for every
 * day + site it covers, so overlapping exports never double-count. Overheads are a
 * current list (newest sheet wins); campaigns are merged by name + start date.
 */

const DATED: EntityId[] = ["sale", "shift", "purchase", "stockcount", "booking", "payout", "payroll", "cashup", "ledger", "review"];
/** Lists that describe "how things are now": the newest sheet replaces the older ones. */
const CURRENT: EntityId[] = ["cost", "recipe"];

export function dayOf(entity: EntityId, r: AnyRecord): string | null {
  if (entity === "sale") return (r as SaleRecord).occurredAt.slice(0, 10);
  if (entity === "shift") return (r as ShiftRecord).start.slice(0, 10);
  if (entity === "booking") return (r as BookingRecord).at.slice(0, 10);
  if (entity === "payroll") return (r as PayrollRecord).periodEnd;
  if (DATED.includes(entity)) return (r as { date: string }).date ?? null;
  return null;
}

const siteOf = (r: AnyRecord) => ((r as { location?: string | null }).location ?? "").trim();

/** Same entity + same column set (+ an owner-named site) = same series. */
export function seriesKeyFor(entity: EntityId, headers: string[], site?: string | null) {
  const layout = createHash("sha1").update([...new Set(headers.map(normHeader))].sort().join("|")).digest("hex").slice(0, 10);
  return `${entity}|${layout}${site ? `|site:${site.trim().toLowerCase()}` : ""}`;
}

export const seriesOf = (d: Dataset) => d.seriesKey ?? `${d.entity}|file:${d.filename}`;

export interface SeriesUpload {
  datasetId: string;
  filename: string;
  importedAt: string;
  rows: number;
  kept: number; // rows still used after newer uploads replaced overlapping days
  from: string | null;
  to: string | null;
  errorCount: number;
  method: Dataset["method"];
  templateName?: string;
}

export interface SeriesInfo {
  key: string;
  entity: EntityId;
  label: string;
  site: string | null;
  from: string | null;
  to: string | null;
  rows: number;
  uploads: SeriesUpload[]; // newest first
  gaps: { from: string; to: string }[]; // runs of 7+ days with no data inside the history
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function gapsIn(days: Set<string>): { from: string; to: string }[] {
  const sorted = [...days].sort();
  const out: { from: string; to: string }[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const next = addDays(sorted[i - 1], 1);
    if (next < sorted[i] && Date.parse(sorted[i]) - Date.parse(sorted[i - 1]) >= 8 * 86400000) out.push({ from: next, to: addDays(sorted[i], -1) });
  }
  return out;
}

/** Merge every dataset's records into one history, newest upload winning per series/day/site. */
export function mergeHistory(datasets: Dataset[], recordsOf: (id: string) => AnyRecord[]): { data: RecordsByEntity; series: SeriesInfo[] } {
  const data: RecordsByEntity = emptyRecords();
  const groups = new Map<string, Dataset[]>();
  for (const d of datasets) groups.set(seriesOf(d), [...(groups.get(seriesOf(d)) ?? []), d]);
  const series: SeriesInfo[] = [];

  for (const [key, list] of groups) {
    const entity = list[0].entity;
    const newestFirst = [...list].sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1));
    const site = newestFirst[0].site ?? null;
    const withSite = (r: AnyRecord) => (site && !siteOf(r) ? ({ ...r, location: site } as AnyRecord) : r);
    const uploads: SeriesUpload[] = [];
    const days = new Set<string>();
    let rows = 0;

    if (DATED.includes(entity)) {
      const covered = new Set<string>();
      for (const d of newestFirst) {
        const recs = recordsOf(d.id).map(withSite);
        const mine = new Set<string>();
        let kept = 0;
        for (const r of recs) {
          const day = dayOf(entity, r);
          if (!day) continue;
          const k = `${day}|${siteOf(r)}`;
          mine.add(k);
          if (covered.has(k)) continue;
          (data[entity] as AnyRecord[]).push(r);
          days.add(day);
          kept++;
        }
        for (const k of mine) covered.add(k);
        rows += kept;
        uploads.push(uploadInfo(d, recs.length, kept));
      }
    } else if (CURRENT.includes(entity)) {
      // A bills sheet or recipe book is a current list: the newest one replaces earlier ones in this series.
      newestFirst.forEach((d, i) => {
        const recs = entity === "cost" ? recordsOf(d.id).map(withSite) : recordsOf(d.id);
        if (i === 0) {
          (data[entity] as AnyRecord[]).push(...recs);
          rows += recs.length;
        }
        uploads.push(uploadInfo(d, recs.length, i === 0 ? recs.length : 0));
      });
    } else {
      const seen = new Set<string>();
      for (const d of newestFirst) {
        const recs = recordsOf(d.id) as MarketingRecord[];
        let kept = 0;
        for (const r of recs) {
          const k = `${r.campaign.toLowerCase()}|${r.startDate ?? ""}`;
          if (seen.has(k)) continue;
          seen.add(k);
          data.marketing.push(r);
          if (r.startDate) days.add(r.startDate);
          kept++;
        }
        rows += kept;
        uploads.push(uploadInfo(d, recs.length, kept));
      }
    }

    const sortedDays = [...days].sort();
    series.push({
      key,
      entity,
      label: newestFirst[0].templateName ?? newestFirst[0].filename,
      site,
      from: sortedDays[0] ?? null,
      to: sortedDays[sortedDays.length - 1] ?? null,
      rows,
      uploads,
      gaps: DATED.includes(entity) ? gapsIn(days) : [],
    });
  }
  return { data, series };
}

function uploadInfo(d: Dataset, rows: number, kept: number): SeriesUpload {
  return { datasetId: d.id, filename: d.filename, importedAt: d.importedAt, rows, kept, from: d.from ?? null, to: d.to ?? null, errorCount: d.errorCount, method: d.method, templateName: d.templateName };
}

/** Days (per site) a new upload shares with the history already stored for its series. */
export function overlapWith(entity: EntityId, incoming: AnyRecord[], existing: AnyRecord[]) {
  if (!DATED.includes(entity)) return { days: [] as string[], incomingHasSites: false };
  const have = new Set(existing.map((r) => `${dayOf(entity, r)}|${siteOf(r)}`));
  const days = new Set<string>();
  for (const r of incoming) if (have.has(`${dayOf(entity, r)}|${siteOf(r)}`)) days.add(dayOf(entity, r)!);
  return { days: [...days].sort(), incomingHasSites: incoming.some((r) => siteOf(r) !== "") };
}

/** A big overlap with no site column could be an update OR another site: ask the owner. */
export const OVERLAP_ASK_DAYS = 3;
