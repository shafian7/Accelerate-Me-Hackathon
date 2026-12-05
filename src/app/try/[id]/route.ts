import { NextResponse } from "next/server";
import { DEMO_COOKIE, isDemo } from "@/lib/demo";

/** "Start simulation": open the real app on a sample venue (read-only, no account needed). */
export async function GET(req: Request, ctx: RouteContext<"/try/[id]">) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  if (!isDemo(id)) return NextResponse.redirect(new URL("/demo", url.origin));
  const res = NextResponse.redirect(new URL("/workspace", url.origin));
  res.cookies.set(DEMO_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: url.protocol === "https:", path: "/", maxAge: 60 * 60 * 4 });
  return res;
}
