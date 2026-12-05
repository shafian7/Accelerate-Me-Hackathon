import { NextResponse } from "next/server";
import { runForecast } from "@/lib/forecast/run";

export async function GET(req: Request) {
  const start = new URL(req.url).searchParams.get("start");
  const { forecast, staffing } = await runForecast(start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : undefined);
  return NextResponse.json({ forecast, staffing });
}
