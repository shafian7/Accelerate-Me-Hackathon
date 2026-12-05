import { NextResponse } from "next/server";
import { undoImport } from "@/lib/importer";

/** Removes an import and forgets its remembered column matching. */
export async function POST(_req: Request, ctx: RouteContext<"/api/datasets/[id]/undo">) {
  const { id } = await ctx.params;
  await undoImport(id);
  return NextResponse.json({ ok: true });
}
