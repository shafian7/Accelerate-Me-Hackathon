import { NextResponse } from "next/server";
import { paymentsEnabled, portalUrl } from "@/lib/billing";
import { readOwnWorkspace } from "@/lib/store";

/** Sends a subscriber to Stripe's billing portal (change card or sites, download invoices, cancel). */
export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  const ws = await readOwnWorkspace();
  const customer = ws.billing?.customerId;
  if (!paymentsEnabled() || !customer) return NextResponse.redirect(new URL("/billing?portal=unavailable", origin), 303);
  try {
    return NextResponse.redirect(await portalUrl(customer, origin), 303);
  } catch (e) {
    console.error("portal", e);
    return NextResponse.redirect(new URL("/billing?portal=error", origin), 303);
  }
}
