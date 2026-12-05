import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cloudMode, SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";

// The marketing site, demos and pricing are open to everyone; checkout needs an account so the plan is linked to it.
const PUBLIC = [/^\/login$/, /^\/auth\//, /^\/samples\//, /^\/welcome$/, /^\/demo(\/.*)?$/, /^\/pricing$/];

/** Keeps the Supabase session fresh and sends signed-out visitors to the public site or /login (cloud mode only). */
export async function proxy(request: NextRequest) {
  if (!cloudMode()) return NextResponse.next();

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
  const { pathname, search } = request.nextUrl;

  if (!signedIn && !PUBLIC.some((re) => re.test(pathname))) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    const url = request.nextUrl.clone();
    // Visitors landing on the app's front door see the public site; deep links go to sign-in and back.
    url.pathname = pathname === "/" ? "/welcome" : "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (signedIn && pathname === "/login") return NextResponse.redirect(new URL("/", request.url));
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
