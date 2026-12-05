import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cloudMode, SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";

const DEMO_COOKIE = "pl_demo";
const DEMOS = new Set(["cafe", "curry", "restaurant"]);

// The marketing site, demos and pricing are open to everyone; checkout needs an account so the plan is linked to it.
const PUBLIC = [/^\/$/, /^\/login$/, /^\/auth\//, /^\/samples\//, /^\/demo(\/.*)?$/, /^\/try\//, /^\/pricing$/];
// What a signed-out visitor exploring a demo may open: the app's pages (read-only) and its read APIs.
const DEMO_OK = [/^\/(workspace|actions|pnl|menu|insights|forecast|upload|billing)(\/.*)?$/, /^\/api\/(summary|forecast)$/];
// Signing in or paying always happens on the real account, so leaving the demo first.
const ENDS_DEMO = [/^\/login$/, /^\/auth\//, /^\/checkout(\/.*)?$/];

/** Keeps the Supabase session fresh and decides who may see what. */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const endDemo = ENDS_DEMO.some((re) => re.test(pathname)) && request.cookies.has(DEMO_COOKIE);
  const finish = (res: NextResponse) => {
    if (endDemo) res.cookies.delete(DEMO_COOKIE);
    return res;
  };
  if (endDemo) request.cookies.delete(DEMO_COOKIE);
  if (!cloudMode()) return finish(NextResponse.next({ request }));

  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const inDemo = !endDemo && DEMOS.has(request.cookies.get(DEMO_COOKIE)?.value ?? "");

  if (!signedIn && !PUBLIC.some((re) => re.test(pathname)) && !(inDemo && DEMO_OK.some((re) => re.test(pathname)))) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: inDemo ? "This is a demo, so nothing can be saved." : "Please sign in again." }, { status: 401 });
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return finish(NextResponse.redirect(url));
  }
  // The website stays the front door for everyone; only the sign-in page sends signed-in owners on.
  if (signedIn && pathname === "/login") return finish(NextResponse.redirect(new URL("/workspace", request.url)));
  return finish(response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
