import { connection } from "next/server";
import { currentUser } from "@/lib/store";
import { cloudMode } from "@/lib/supabase/config";

export async function UserMenu() {
  if (!cloudMode()) return <span className="pill bg-stone-100 text-stone-600" title="No accounts: data is stored on this computer">Local mode</span>;
  await connection();
  const user = await currentUser();
  if (!user) return null;
  return (
    <form action="/auth/signout" method="post" className="flex min-w-0 items-center justify-between gap-3">
      <span className="hidden min-w-0 truncate text-stone-600 md:inline" title={user.email ?? undefined}>{user.email}</span>
      <button className="shrink-0 text-stone-500 hover:text-stone-900">Sign out</button>
    </form>
  );
}
