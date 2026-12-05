import { NextResponse } from "next/server";
import { LOCKED_MESSAGE, uploadAccess } from "@/lib/entitlements";
import { commitUpload } from "@/lib/importer";
import { specSchema } from "@/lib/specSchema";

export async function POST(req: Request, ctx: RouteContext<"/api/uploads/[id]/commit">) {
  const access = await uploadAccess();
  if (!access.allowed) return NextResponse.json({ error: LOCKED_MESSAGE[access.reason!], locked: access.reason }, { status: 402 });
  const { id } = await ctx.params;
  const body = await req.json();
  const parsed = specSchema.safeParse(body.spec);
  if (!parsed.success) return NextResponse.json({ error: "Invalid mapping" }, { status: 400 });
  try {
    const dataset = await commitUpload(id, parsed.data, {
      templateName: typeof body.templateName === "string" ? body.templateName : undefined,
      site: typeof body.site === "string" ? body.site.slice(0, 60) : null,
    });
    return NextResponse.json({ dataset });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed" }, { status: 400 });
  }
}
