import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Landing point for the sign-up email link (PKCE code or token hash). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("next") ?? "/workspace";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/workspace";
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const supabase = await createClient();

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("This link is incomplete.") };

  if (error) {
    const msg = "That link has expired or was opened in a different browser — sign in, or create your account again.";
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(msg)}`, url.origin));
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
