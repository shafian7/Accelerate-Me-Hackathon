import Link from "next/link";

export function Logo({ dark = false, href = "/" }: { dark?: boolean; href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5" aria-label="TrueMargin home">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-sm font-black text-ink">T</span>
      <span className={`text-lg font-semibold tracking-tight ${dark ? "text-white" : "text-ink"}`}>TrueMargin</span>
    </Link>
  );
}
