import Link from "next/link";
import { connection } from "next/server";
import { currentUser } from "@/lib/store";

const cls = "text-[15px] font-medium text-ink underline decoration-brand decoration-2 underline-offset-[6px] hover:decoration-ink";

/** "Log in" for visitors; signed-in owners get a way into their own workspace instead. */
export async function SiteAccountLink() {
  await connection();
  const user = await currentUser();
  return user ? <Link href="/workspace" className={cls}>My workspace</Link> : <LoginLink />;
}

export const LoginLink = () => <Link href="/login" className={cls}>Log in</Link>;
