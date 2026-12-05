import { NextResponse } from "next/server";
import { z } from "zod";
import { newId, updateWorkspace } from "@/lib/store";

const eventSchema = z.object({
  name: z.string().trim().min(1).max(80),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  change: z.number().min(-1).max(3),
  fromHour: z.number().int().min(0).max(23).nullable().optional(),
  toHour: z.number().int().min(0).max(23).nullable().optional(),
  like: z.enum(["eid-fitr", "eid-adha", "diwali", "bank-holiday"]).nullable().optional(),
});

export async function POST(req: Request) {
  const parsed = eventSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid event" }, { status: 400 });
  const e = parsed.data;
  if (e.end < e.start) return NextResponse.json({ error: "End date is before the start date" }, { status: 400 });
  const event = { id: newId(), ...e, fromHour: e.fromHour ?? null, toHour: e.fromHour == null ? null : e.toHour ?? 23, like: e.like ?? null };
  await updateWorkspace((ws) => {
    ws.settings.ownerEvents = [...(ws.settings.ownerEvents ?? []), event].slice(-50);
  });
  return NextResponse.json({ event });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  await updateWorkspace((ws) => {
    ws.settings.ownerEvents = (ws.settings.ownerEvents ?? []).filter((e) => e.id !== id);
  });
  return NextResponse.json({ ok: true });
}
