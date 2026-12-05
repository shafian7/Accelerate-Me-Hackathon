import { NextResponse } from "next/server";
import { uploadAndMaybeImport } from "@/lib/importer";

// Hosting platforms cap request bodies (Vercel: 4.5 MB), so stay under that.
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a CSV file" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File is over 4 MB — export a shorter date range (e.g. 3 months at a time) and upload each part" }, { status: 413 });
  try {
    const out = await uploadAndMaybeImport(file.name, await file.text(), { useAi: form.get("useAi") !== "false" });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read that file" }, { status: 400 });
  }
}
