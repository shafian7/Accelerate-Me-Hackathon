import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { LoginLink, SiteAccountLink } from "@/components/SiteAccountLink";

const LINKS = [
  { href: "/#product", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/demo", label: "Demos" },
  { href: "/pricing", label: "Pricing" },
];

/** The public site: landing, demos, pricing, checkout and sign-in. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-5">
          <Logo href="/" />
          <nav className="hidden flex-1 items-center justify-center gap-8 text-[15px] font-medium text-stone-700 md:flex" aria-label="Site">
            {LINKS.map((l) => <Link key={l.href} href={l.href} className="transition-colors hover:text-ink">{l.label}</Link>)}
          </nav>
          <div className="ml-auto flex items-center gap-4 md:ml-0">
            <Suspense fallback={<LoginLink />}><SiteAccountLink /></Suspense>
            <Link href="/demo" className="btn-accent px-5 py-2.5 text-[15px]">Demo <span aria-hidden>→</span></Link>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="bg-ink text-stone-400">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-[2fr_1fr_1fr]">
          <div className="space-y-3">
            <Logo dark href="/" />
            <p className="max-w-sm text-sm">Profit analytics for UK cafés, restaurants and bars — from the exports you already have.</p>
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-white">Product</div>
            <Link href="/demo" className="block hover:text-white">Demos</Link>
            <Link href="/pricing" className="block hover:text-white">Pricing</Link>
            <Link href="/login" className="block hover:text-white">Log in</Link>
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-white">Your data</div>
            <p>Private to your account. Staff names are stored only as anonymous codes.</p>
          </div>
        </div>
        <div className="border-t border-white/10 py-5 text-center text-xs">© 2026 TrueMargin · Made in Manchester</div>
      </footer>
    </div>
  );
}
