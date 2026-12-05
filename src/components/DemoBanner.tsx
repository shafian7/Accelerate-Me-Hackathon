import Link from "next/link";
import { DEMOS, type DemoId } from "@/lib/demo";
import { activeDemo } from "@/lib/store";

/** Shown across the app while a visitor explores a sample venue. */
export async function DemoBanner() {
  const id = await activeDemo();
  if (!id) return null;
  const others = (Object.keys(DEMOS) as DemoId[]).filter((d) => d !== id);
  return (
    <div className="sticky top-0 z-40 bg-brand text-ink md:top-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5 text-sm md:px-8">
        <span className="rounded bg-ink px-2 py-0.5 text-[11px] font-bold tracking-wide text-brand uppercase">Demo</span>
        <span className="min-w-0">
          You&apos;re exploring <span className="font-semibold">{DEMOS[id].name}</span> — real sample data, read-only.
        </span>
        <span className="hidden items-center gap-2 text-ink/70 lg:inline-flex">
          Try:
          {others.map((o) => <Link key={o} href={`/try/${o}`} prefetch={false} className="font-medium underline underline-offset-2 hover:text-ink">{DEMOS[o].name}</Link>)}
        </span>
        <span className="ml-auto flex items-center gap-3">
          <Link href="/try/exit" prefetch={false} className="font-medium underline underline-offset-2">Exit demo</Link>
          <Link href="/try/exit?to=/pricing" className="btn px-3 py-1.5" prefetch={false}>Start finding margins →</Link>
        </span>
      </div>
    </div>
  );
}
