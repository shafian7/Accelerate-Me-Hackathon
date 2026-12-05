import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { cookies } from "next/headers";
import { cache as perRequest } from "react";
import { gunzipSync, gzipSync } from "zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, cloudMode } from "./supabase/config";
import type { Billing } from "./billing";
import { createClient } from "./supabase/server";
import { mergeHistory } from "./history";
import { DEMO_COOKIE, isDemo, loadDemo, type DemoId } from "./demo";
import type { AnyRecord, EntityId, RecordsByEntity } from "./canonical";
import type { MappingSpec, RowError } from "./mapping";
import type { Suggestion } from "./suggest";
import type { Template } from "./templates";
import type { ColumnProfile } from "./csv";

/**
 * Workspace storage. Two backends behind one API:
 * - cloud (Supabase configured): one workspace per signed-in account — a JSON document in
 *   `workspaces` plus files in a private bucket, all guarded by row-level security;
 * - local (no Supabase env): a single workspace in ./data, for development.
 */

import type { Benchmarks, BusinessType } from "./benchmarks";
import type { OwnerEvent } from "./forecast/engine";
import type { VenueProfile } from "./venue";
import type { ActionState } from "./actions";
export type { BusinessType };

export interface Upload {
  id: string;
  filename: string;
  uploadedAt: string;
  rowCount: number;
  headers: string[];
  profiles: ColumnProfile[];
  dateOrderAmbiguous: boolean;
  best: EntityId;
  suggestions: Record<EntityId, Suggestion>;
  /** What the layout clean-up did (skipped title lines, totals, unpivoted day columns…). */
  layoutNotes?: string[];
}

export interface Dataset {
  id: string;
  uploadId: string;
  filename: string;
  entity: EntityId;
  spec: MappingSpec;
  importedAt: string;
  recordCount: number;
  errorCount: number;
  errorsSample: RowError[];
  skippedDuplicates: number;
  method: Suggestion["method"];
  templateName?: string;
  /** Fingerprint of the file's contents, so re-uploading the same file replaces it. */
  contentHash?: string;
  /** Date range covered (sales, shifts, purchases). */
  from?: string | null;
  to?: string | null;
  /** Which continuous history this upload belongs to (kind of data + layout + site). */
  seriesKey?: string;
  /** Site name the owner gave a file that has no site column. */
  site?: string | null;
}

export interface Workspace {
  settings: {
    businessType: BusinessType;
    businessName: string;
    /** The owner's own benchmark values, per venue type (defaults fill the gaps). */
    benchmarkOverrides?: Partial<Record<BusinessType, Partial<Benchmarks>>>;
    /** Owner-entered events that adjust the forecast (e.g. "Eid next week, +80% evenings"). */
    ownerEvents?: OwnerEvent[];
    /** Where the venue is, how many seats, opening hours… (drives weather, holidays and per-seat figures). */
    venue?: VenueProfile;
  };
  uploads: Upload[];
  datasets: Dataset[];
  templates: Template[];
  /** Forecasts as they were shown, so later weeks can be checked against what actually happened. */
  forecastLog?: ForecastSnapshot[];
  /** Actions the owner marked done or dismissed, by action id. */
  actions?: Record<string, ActionState>;
  /** What the owner pays for (confirmed with Stripe after checkout). */
  billing?: Billing | null;
}

export interface ForecastSnapshot {
  madeOn: string;
  dataThrough: string;
  days: { date: string; p10: number; p50: number; p90: number }[];
}

const DIR = process.env.DATA_DIR ? path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR) : path.join(process.cwd(), "data");
const WS = path.join(DIR, "workspace.json");

const empty = (): Workspace => ({ settings: { businessType: "cafe", businessName: "My business", benchmarkOverrides: {} }, uploads: [], datasets: [], templates: [] });

export class NotSignedInError extends Error {
  constructor() {
    super("Please sign in again.");
  }
}

type Ctx = { cloud: false; demo?: undefined } | { cloud: true; db: SupabaseClient; uid: string; demo?: undefined } | { cloud: false; demo: DemoId };

/** The demo the visitor is exploring (set by /try/<id>), if any. It takes over every read. */
export const activeDemo = perRequest(async (): Promise<DemoId | null> => {
  try {
    const v = (await cookies()).get(DEMO_COOKIE)?.value ?? "";
    return isDemo(v) ? v : null;
  } catch {
    return null; // outside a request
  }
});

/** The signed-in account, ignoring any demo. */
const accountContext = perRequest(async (): Promise<Exclude<Ctx, { demo: DemoId }>> => {
  if (!cloudMode()) return { cloud: false };
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const uid = data?.claims?.sub;
  if (!uid) throw new NotSignedInError();
  return { cloud: true, db, uid };
});

/** Who is asking — resolved once per request. A demo cookie wins over the account. */
const context = perRequest(async (): Promise<Ctx> => {
  const demo = await activeDemo();
  return demo ? { cloud: false, demo } : accountContext();
});

/** The signed-in user's email (cloud mode), for the header. */
export async function currentUser(): Promise<{ id: string; email: string } | null> {
  if (!cloudMode()) return null;
  try {
    const c = await accountContext();
    if (!c.cloud) return null;
    const { data } = await c.db.auth.getClaims();
    if (!data?.claims?.sub) return null;
    return { id: String(data.claims.sub), email: String(data.claims.email ?? "") };
  } catch {
    return null;
  }
}

// ---------- local backend ----------
let chain: Promise<unknown> = Promise.resolve();
/** Serialises local writes so concurrent requests don't clobber the file. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

async function readLocal(): Promise<Workspace> {
  try {
    return { ...empty(), ...JSON.parse(await fs.readFile(WS, "utf8")) };
  } catch {
    return empty();
  }
}

async function writeLocal(ws: Workspace) {
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(WS + ".tmp", JSON.stringify(ws, null, 1));
  // Windows briefly locks a file that is being read (EPERM/EBUSY on rename): retry for a moment.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(WS + ".tmp", WS);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 8 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw e;
      await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
    }
  }
}

// ---------- cloud backend ----------
async function readCloud(db: SupabaseClient, uid: string): Promise<{ ws: Workspace; version: number | null }> {
  const { data, error } = await db.from("workspaces").select("doc, version").eq("owner", uid).maybeSingle();
  if (error) throw new Error(`Couldn't load your workspace: ${error.message}`);
  if (!data) return { ws: empty(), version: null };
  return { ws: { ...empty(), ...(data.doc as Partial<Workspace>) }, version: data.version as number };
}

/** Writes only if nobody saved in between (version check); returns false on a clash. */
async function writeCloud(db: SupabaseClient, uid: string, ws: Workspace, version: number | null): Promise<boolean> {
  const now = new Date().toISOString();
  if (version === null) {
    const { error } = await db.from("workspaces").insert({ owner: uid, doc: ws, version: 1, updated_at: now });
    if (error?.code === "23505") return false; // created by a parallel request
    if (error) throw new Error(`Couldn't save your workspace: ${error.message}`);
    return true;
  }
  const { data, error } = await db.from("workspaces").update({ doc: ws, version: version + 1, updated_at: now }).eq("owner", uid).eq("version", version).select("version");
  if (error) throw new Error(`Couldn't save your workspace: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

const filePath = (uid: string, kind: "raw" | "records", id: string) => `${uid}/${kind}/${id.replace(/[^a-z0-9-]/gi, "")}${kind === "raw" ? ".csv" : ".json.gz"}`;

async function putFile(db: SupabaseClient, key: string, body: Buffer | string, contentType: string) {
  const { error } = await db.storage.from(BUCKET).upload(key, body, { contentType, upsert: true });
  if (error) throw new Error(`Couldn't store the file: ${error.message}`);
}

async function getFile(db: SupabaseClient, key: string): Promise<Buffer | null> {
  const { data, error } = await db.storage.from(BUCKET).download(key);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

async function removeFolder(db: SupabaseClient, folder: string) {
  for (;;) {
    const { data } = await db.storage.from(BUCKET).list(folder, { limit: 1000 });
    if (!data?.length) return;
    await db.storage.from(BUCKET).remove(data.map((f) => `${folder}/${f.name}`));
    if (data.length < 1000) return;
  }
}

// ---------- public API ----------
export async function readWorkspace(): Promise<Workspace> {
  const c = await context();
  if (c.demo) return structuredClone((await loadDemo(c.demo)).workspace);
  return c.cloud ? (await readCloud(c.db, c.uid)).ws : readLocal();
}

/** The account's own workspace, ignoring any open demo (billing, checkout). */
export async function readOwnWorkspace(): Promise<Workspace> {
  const c = await accountContext();
  return c.cloud ? (await readCloud(c.db, c.uid)).ws : readLocal();
}

/** The account's own workspace even while a demo is open (billing must never land in a demo). */
export async function updateOwnWorkspace<T>(fn: (ws: Workspace) => T): Promise<T> {
  return updateWith(await accountContext(), fn);
}

/** Thrown for writes that make no sense in a demo (uploads, deletes). */
export class DemoReadOnlyError extends Error {
  constructor() {
    super("This is a demo, so nothing can be saved. Start a plan to use your own data.");
  }
}

export async function updateWorkspace<T>(fn: (ws: Workspace) => T): Promise<T> {
  const c = await context();
  // Demos are read-only and shared: apply the change to a throwaway copy.
  if (c.demo) return fn(structuredClone((await loadDemo(c.demo)).workspace));
  return updateWith(c, fn);
}

async function updateWith<T>(c: Exclude<Ctx, { demo: DemoId }>, fn: (ws: Workspace) => T): Promise<T> {
  if (!c.cloud) {
    return locked(async () => {
      const ws = await readLocal();
      const out = fn(ws);
      await writeLocal(ws);
      return out;
    });
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { ws, version } = await readCloud(c.db, c.uid);
    const out = fn(ws);
    if (await writeCloud(c.db, c.uid, ws, version)) return out;
    await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
  }
  throw new Error("Your workspace was busy saving — please try again.");
}

export const newId = () => randomUUID().slice(0, 8);

export async function saveRaw(id: string, text: string) {
  const c = await context();
  if (c.demo) throw new DemoReadOnlyError();
  if (c.cloud) return putFile(c.db, filePath(c.uid, "raw", id), text, "text/csv; charset=utf-8");
  await fs.mkdir(path.join(DIR, "raw"), { recursive: true });
  await fs.writeFile(path.join(DIR, "raw", `${id}.csv`), text);
}

export async function readRaw(id: string): Promise<string> {
  const c = await context();
  if (c.demo) throw new DemoReadOnlyError();
  if (c.cloud) {
    const buf = await getFile(c.db, filePath(c.uid, "raw", id));
    if (!buf) throw new Error("Upload not found");
    return buf.toString("utf8");
  }
  return fs.readFile(path.join(DIR, "raw", `${id.replace(/[^a-z0-9-]/gi, "")}.csv`), "utf8");
}

export async function saveRecords(datasetId: string, records: AnyRecord[]) {
  const c = await context();
  if (c.demo) throw new DemoReadOnlyError();
  if (c.cloud) return putFile(c.db, filePath(c.uid, "records", datasetId), gzipSync(JSON.stringify(records)), "application/gzip");
  await fs.mkdir(path.join(DIR, "records"), { recursive: true });
  await fs.writeFile(path.join(DIR, "records", `${datasetId}.json`), JSON.stringify(records));
}

/** Dataset records never change after import, so they can be cached by owner + id. */
const recordCache = new Map<string, AnyRecord[]>();
const CACHE_MAX = 24;
function remember(key: string, recs: AnyRecord[]) {
  recordCache.set(key, recs);
  while (recordCache.size > CACHE_MAX) recordCache.delete(recordCache.keys().next().value!);
}

async function readRecords(id: string): Promise<AnyRecord[]> {
  const c = await context();
  if (c.demo) return (await loadDemo(c.demo)).records.get(id) ?? [];
  const key = c.cloud ? filePath(c.uid, "records", id) : `local/${id}`;
  const hit = recordCache.get(key);
  if (hit) return hit;
  try {
    const recs = c.cloud
      ? (JSON.parse(gunzipSync((await getFile(c.db, key))!).toString("utf8")) as AnyRecord[])
      : (JSON.parse(await fs.readFile(path.join(DIR, "records", `${id}.json`), "utf8")) as AnyRecord[]);
    remember(key, recs);
    return recs;
  } catch {
    return [];
  }
}

export async function deleteDataset(id: string) {
  if (await activeDemo()) throw new DemoReadOnlyError();
  await updateWorkspace((ws) => {
    ws.datasets = ws.datasets.filter((d) => d.id !== id);
  });
  const c = await context();
  if (c.cloud) {
    recordCache.delete(filePath(c.uid, "records", id));
    await c.db.storage.from(BUCKET).remove([filePath(c.uid, "records", id)]);
    return;
  }
  recordCache.delete(`local/${id}`);
  await fs.rm(path.join(DIR, "records", `${id}.json`), { force: true });
}

/** Removes every upload, dataset and saved mapping (keeps the account). */
export async function resetWorkspace() {
  const c = await context();
  if (c.demo) throw new DemoReadOnlyError();
  if (c.cloud) {
    for (const k of [...recordCache.keys()]) if (k.startsWith(`${c.uid}/`)) recordCache.delete(k);
    await removeFolder(c.db, `${c.uid}/raw`);
    await removeFolder(c.db, `${c.uid}/records`);
    const { error } = await c.db.from("workspaces").delete().eq("owner", c.uid);
    if (error) throw new Error(`Couldn't clear your workspace: ${error.message}`);
    return;
  }
  for (const k of [...recordCache.keys()]) if (k.startsWith("local/")) recordCache.delete(k);
  await locked(async () => {
    for (const sub of ["raw", "records", "workspace.json"]) await fs.rm(path.join(DIR, sub), { recursive: true, force: true });
  });
}

/** Every upload merged into one history (newest upload wins per series/day/site), plus a summary per series. */
export async function loadHistory(datasets: Dataset[]) {
  const all = await Promise.all(datasets.map((d) => readRecords(d.id)));
  const byId = new Map(datasets.map((d, i) => [d.id, all[i]]));
  return mergeHistory(datasets, (id) => byId.get(id) ?? []);
}

export async function loadAllRecords(datasets: Dataset[]): Promise<RecordsByEntity> {
  return (await loadHistory(datasets)).data;
}

/** Raw records of specific datasets (for overlap checks before importing). */
export const loadRecordsOf = async (ids: string[]) => (await Promise.all(ids.map((id) => readRecords(id)))).flat();

export const overridesFor = (ws: Workspace) => ws.settings.benchmarkOverrides?.[ws.settings.businessType];
