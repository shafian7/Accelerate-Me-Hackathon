import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/demo";

/** Leave the demo. `?to=/pricing` sends the visitor on to a page of the public site. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = url.searchParams.get("to");
  const dest = to && to.startsWith("/") && !to.startsWith("//") ? to : "/";
  const res = NextResponse.redirect(new URL(dest, url.origin));
  res.cookies.delete(DEMO_COOKIE);
  return res;
}
