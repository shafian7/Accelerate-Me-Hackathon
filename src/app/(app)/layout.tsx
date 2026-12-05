import Link from "next/link";
import { Suspense } from "react";
import { ActiveMobileLinks, ActiveSidebarLinks, Icon, MobileLinks, SidebarLinks } from "@/components/AppNav";
import { DemoBanner } from "@/components/DemoBanner";
import { Logo } from "@/components/Logo";
import { UserMenu } from "@/components/UserMenu";

/** The signed-in app: black sidebar on desktop, a compact bar on phones. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  const user = <Suspense fallback={null}><UserMenu /></Suspense>;
  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-ink md:flex">
        <div className="px-5 pt-5 pb-7"><Logo dark href="/workspace" /></div>
        <nav className="flex-1 space-y-0.5 px-3 text-sm" aria-label="Main">
          <Suspense fallback={<SidebarLinks />}><ActiveSidebarLinks /></Suspense>
        </nav>
        <div className="mx-3 mb-3 rounded-xl bg-white/5 p-3 text-xs text-stone-300">
          <div className="font-medium text-white">See it on a real venue</div>
          <Link href="/demo" className="mt-2 inline-flex items-center gap-1.5 font-semibold text-brand hover:underline"><Icon name="play" className="h-3.5 w-3.5" /> Watch a demo</Link>
        </div>
        <div className="border-t border-white/10 px-5 py-4 text-sm text-stone-300 [&_button]:text-stone-400 [&_button:hover]:text-white">{user}</div>
      </aside>

      <header className="sticky top-0 z-30 bg-ink md:hidden">
        <div className="flex items-center justify-between px-4 py-3 text-stone-300 [&_button]:text-stone-300">
          <Logo dark href="/workspace" />
          <div className="text-xs">{user}</div>
        </div>
        <nav className="grid grid-cols-8 gap-0.5 px-1 pb-2 text-[10px]" aria-label="Main">
          <Suspense fallback={<MobileLinks />}><ActiveMobileLinks /></Suspense>
        </nav>
      </header>

      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={null}><DemoBanner /></Suspense>
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 md:px-8">{children}</main>
        <footer className="mx-auto w-full max-w-6xl px-5 py-6 text-xs text-stone-500 md:px-8">
          Benchmarks are rules of thumb for UK independents — tune them for your venue. Staff names are stored only as anonymous codes.
        </footer>
      </div>
    </div>
  );
}
