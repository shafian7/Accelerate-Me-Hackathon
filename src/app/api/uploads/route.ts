import { NextResponse } from "next/server";
import { LOCKED_MESSAGE, uploadAccess } from "@/lib/entitlements";
import { gunzipSync } from "zlib";
import { uploadAndMaybeImport } from "@/lib/importer";
import { decodeText } from "@/lib/layout";

// Hosting platforms cap request bodies (Vercel: 4.5 MB). The browser gzips files first,
// so about 40 MB of CSV fits; bigger files are split into parts by the browser.
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_UNZIPPED = 80 * 1024 * 1024;

export async function POST(req: Request) {
  const access = await uploadAccess();
  if (!access.allowed) return NextResponse.json({ error: LOCKED_MESSAGE[access.reason!], locked: access.reason }, { status: 402 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File is too large to send in one go — export a shorter date range and upload each part" }, { status: 413 });
  const name = String(form.get("name") ?? file.name);
  try {
    let bytes = new Uint8Array(await file.arrayBuffer());
    if (form.get("gzip") === "true") bytes = new Uint8Array(gunzipSync(bytes, { maxOutputLength: MAX_UNZIPPED }));
    const out = await uploadAndMaybeImport(name, decodeText(bytes), { useAi: form.get("useAi") !== "false", auto: form.get("auto") === "true" });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read that file" }, { status: 400 });
  }
}
