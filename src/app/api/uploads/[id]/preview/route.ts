import { NextResponse } from "next/server";
import { LOCKED_MESSAGE, uploadAccess } from "@/lib/entitlements";
import { previewUpload } from "@/lib/importer";
import { specSchema } from "@/lib/specSchema";

export async function POST(req: Request, ctx: RouteContext<"/api/uploads/[id]/preview">) {
  const access = await uploadAccess();
  if (!access.allowed) return NextResponse.json({ error: LOCKED_MESSAGE[access.reason!], locked: access.reason }, { status: 402 });
  const { id } = await ctx.params;
  const parsed = specSchema.safeParse((await req.json()).spec);
  if (!parsed.success) return NextResponse.json({ error: "Invalid mapping" }, { status: 400 });
  try {
    return NextResponse.json(await previewUpload(id, parsed.data));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Preview failed" }, { status: 404 });
  }
}
