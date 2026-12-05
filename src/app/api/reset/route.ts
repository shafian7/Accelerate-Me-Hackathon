import { NextResponse } from "next/server";
import { resetWorkspace } from "@/lib/store";

export async function POST() {
  await resetWorkspace();
  return NextResponse.json({ ok: true });
}
