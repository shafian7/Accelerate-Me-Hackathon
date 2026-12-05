"use client";

import { useEffect } from "react";

/** Shown instead of a blank "page couldn't load" when a server step fails. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest?: unknown }).digest) : null;
  return (
    <div className="card mx-auto max-w-lg space-y-3">
      <h1 className="text-xl font-semibold">We couldn&apos;t load your workspace</h1>
      <p className="text-sm text-stone-600">
        Something went wrong on our side while fetching your data — usually a temporary connection problem. Try again in a moment. If it keeps happening, sign out and back in, or contact us
        {digest ? <> quoting code <span className="font-mono">{digest}</span></> : null}.
      </p>
      <div className="flex gap-2">
        <button className="btn" onClick={() => retry()}>Try again</button>
        <form action="/auth/signout" method="post"><button className="btn-ghost">Sign out</button></form>
      </div>
    </div>
  );
}
