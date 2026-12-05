import { NextResponse } from "next/server";
import { z } from "zod";
import { activeDemo, updateWorkspace } from "@/lib/store";
import { todayUk } from "@/lib/status";

const schema = z.object({
  id: z.string().min(1).max(120),
  /** null puts the action back on the list. */
  status: z.enum(["done", "dismissed"]).nullable(),
  impactMonthly: z.number().min(0).max(10_000_000).optional(),
});

/** Marks an action done or dismissed (or undoes that). */
export async function POST(req: Request) {
  if (await activeDemo()) return NextResponse.json({ error: "This is a demo, so nothing can be saved." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const { id, status, impactMonthly } = parsed.data;
  const actions = await updateWorkspace((ws) => {
    const all = { ...(ws.actions ?? {}) };
    if (status === null) delete all[id];
    else all[id] = { status, at: todayUk(), ...(status === "done" && impactMonthly !== undefined ? { impactAtDone: impactMonthly } : {}) };
    // Keep the list from growing forever: dated actions (day-YYYY-MM-DD) older than 60 days go.
    const cutoff = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    for (const k of Object.keys(all)) if (/^day-\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(4) < cutoff) delete all[k];
    ws.actions = all;
    return all;
  });
  return NextResponse.json({ actions });
}
