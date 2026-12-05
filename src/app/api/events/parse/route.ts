import { NextResponse } from "next/server";
import { parseOwnerEvents } from "@/lib/eventParse";

export async function POST(req: Request) {
  const { text } = await req.json().catch(() => ({ text: "" }));
  if (typeof text !== "string" || !text.trim()) return NextResponse.json({ error: "Describe what's coming up" }, { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const parsed = await parseOwnerEvents(text, today);
  if (!parsed) return NextResponse.json({ error: "AI isn't available on this server — add the event with the form below instead." }, { status: 503 });
  return NextResponse.json(parsed);
}
