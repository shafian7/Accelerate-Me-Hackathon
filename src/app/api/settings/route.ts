import { NextResponse } from "next/server";
import { z } from "zod";
import { BENCHMARK_DEFS, type Benchmarks } from "@/lib/benchmarks";
import { updateWorkspace } from "@/lib/store";

const benchmarkShape = Object.fromEntries(BENCHMARK_DEFS.map((d) => [d.key, z.number().min(d.min).max(d.max).optional()])) as Record<keyof Benchmarks, z.ZodOptional<z.ZodNumber>>;

const schema = z.object({
  businessType: z.enum(["cafe", "restaurant", "bar", "takeaway"]).optional(),
  businessName: z.string().trim().min(1).max(80).optional(),
  /** Overrides for the current venue type; null resets them to the defaults. */
  benchmarks: z.object(benchmarkShape).strict().nullable().optional(),
});

export async function PUT(req: Request) {
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid settings" }, { status: 400 });
  const { benchmarks, ...rest } = parsed.data;
  const settings = await updateWorkspace((ws) => {
    ws.settings = { ...ws.settings, ...rest };
    if (benchmarks !== undefined) {
      const all = { ...(ws.settings.benchmarkOverrides ?? {}) };
      if (benchmarks === null) delete all[ws.settings.businessType];
      else all[ws.settings.businessType] = benchmarks;
      ws.settings.benchmarkOverrides = all;
    }
    return ws.settings;
  });
  return NextResponse.json({ settings });
}
