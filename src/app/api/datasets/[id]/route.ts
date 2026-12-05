import { NextResponse } from "next/server";
import { deleteDataset } from "@/lib/store";

export async function DELETE(_req: Request, ctx: RouteContext<"/api/datasets/[id]">) {
  const { id } = await ctx.params;
  await deleteDataset(id);
  return NextResponse.json({ ok: true });
}
