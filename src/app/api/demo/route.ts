import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { commitUpload, createUpload } from "@/lib/importer";
import { resetWorkspace, updateWorkspace } from "@/lib/store";

/** Loads sample exports through the same pipeline a user would (templates/rules, no AI). */
const SETS = {
  cafe: {
    files: ["square-item-sales.csv", "deputy-timesheets.csv", "overheads.csv", "marketing.csv", "cafe-purchases.csv"],
    settings: { businessType: "cafe" as const, businessName: "Demo: Northern Quarter Coffee Co." },
  },
  curry: {
    files: ["curry-house-sales-by-hour.csv", "curry-house-rota.csv", "curry-house-overheads.csv", "curry-house-purchases.csv"],
    settings: { businessType: "restaurant" as const, businessName: "Demo: Rusholme curry house" },
  },
};

export async function POST(req: Request) {
  const set = new URL(req.url).searchParams.get("set") === "curry" ? "curry" : "cafe";
  const dir = path.join(process.cwd(), "public", "samples");
  await resetWorkspace();
  const results = [];
  for (const f of SETS[set].files) {
    // Read from disk locally; on hosts where public/ isn't on the function's disk, fetch the static file.
    const text = await fs.readFile(path.join(dir, f), "utf8").catch(() =>
      fetch(new URL(`/samples/${f}`, req.url)).then((r) => (r.ok ? r.text() : null)).catch(() => null),
    );
    if (text === null) continue;
    const { upload } = await createUpload(f, text, { useAi: false });
    const ds = await commitUpload(upload.id, upload.suggestions[upload.best].spec);
    results.push({ file: f, entity: ds.entity, records: ds.recordCount, errors: ds.errorCount });
  }
  await updateWorkspace((ws) => (ws.settings = { ...ws.settings, ...SETS[set].settings, benchmarkOverrides: {}, ownerEvents: [] }));
  return NextResponse.json({ set, results });
}
