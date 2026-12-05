import { NextResponse } from "next/server";
import { createCheckout, paymentsEnabled } from "@/lib/billing";
import { isPlan } from "@/lib/plans";
import { currentUser } from "@/lib/store";
import { cloudMode } from "@/lib/supabase/config";

/** Starts a Stripe Checkout session for the signed-in owner and returns its client secret. */
export async function POST(req: Request) {
  if (!paymentsEnabled()) return NextResponse.json({ error: "Payments aren't set up yet." }, { status: 503 });
  const { plan, interval, sites } = (await req.json().catch(() => ({}))) as { plan?: string; interval?: string; sites?: number };
  if (!plan || !isPlan(plan)) return NextResponse.json({ error: "Unknown plan." }, { status: 400 });
  const user = await currentUser();
  if (cloudMode() && !user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  try {
    const clientSecret = await createCheckout(plan, { interval: interval === "year" ? "year" : "month", sites: Number(sites) || 1, origin: new URL(req.url).origin, userId: user?.id ?? null, email: user?.email || null });
    return NextResponse.json({ clientSecret });
  } catch (e) {
    console.error("checkout", e);
    return NextResponse.json({ error: "Stripe couldn't start checkout. Please try again in a moment." }, { status: 502 });
  }
}
