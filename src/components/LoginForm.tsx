"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/workspace");

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<"signin" | "signup">(params.get("mode") === "signup" ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "info"; text: string } | null>(params.get("error") ? { tone: "error", text: params.get("error")! } : null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const supabase = createClient();
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(next);
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next)}` },
        });
        if (error) throw error;
        if (data.session) {
          router.replace(next);
          router.refresh();
        } else {
          setMsg({ tone: "info", text: `Almost there — we've emailed a link to ${email}. Open it to finish creating your account.` });
        }
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : "Something went wrong";
      setMsg({ tone: "error", text: /failed to fetch|network/i.test(text) ? "Can't reach the sign-in service — check your connection and try again." : text });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div className="flex gap-1 rounded-lg bg-stone-100 p-1 text-sm">
        {(["signin", "signup"] as const).map((m) => (
          <button key={m} type="button" onClick={() => { setMode(m); setMsg(null); }} className={`flex-1 rounded-md py-1.5 ${mode === m ? "bg-white font-medium shadow-sm" : "text-stone-600"}`}>
            {m === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" type="email" required autoComplete="email" className="input mt-1 block w-full" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} className="input mt-1 block w-full" value={password} onChange={(e) => setPassword(e.target.value)} />
        {mode === "signup" && <p className="mt-1 text-xs text-stone-500">At least 8 characters.</p>}
      </div>
      <button className="btn w-full" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
      {msg && <p className={`text-sm ${msg.tone === "error" ? "text-red-700" : "text-emerald-800"}`}>{msg.text}</p>}
    </form>
  );
}
