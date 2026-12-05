"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { InsightsPeek } from "./InsightsPeek";

const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  upload: <path d="M12 15V4m0 0-4 4m4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />,
  chart: <path d="M4 20V10m6 10V4m6 16v-7m4 7H2" />,
  forecast: <path d="M3 17l5-5 4 4 8-8m0 0h-5m5 0v5" />,
};

const NAV = [
  { href: "/", label: "Workspace", short: "Home", icon: "home" },
  { href: "/insights", label: "Insights", short: "Insights", icon: "chart" },
  { href: "/forecast", label: "Forecast & staffing", short: "Forecast", icon: "forecast" },
  { href: "/upload", label: "Import data", short: "Import", icon: "upload" },
];

const HIDDEN = ["/login", "/auth"];

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-800 text-sm font-bold text-white">P</span>
      <span className="leading-tight">
        <span className="block font-semibold text-stone-900">ProfitLens</span>
        <span className="block text-xs text-stone-500">for hospitality</span>
      </span>
    </Link>
  );
}

/** App navigation: a fixed left sidebar on desktop, a compact top bar on phones. */
export function Sidebar({ user }: { user: ReactNode }) {
  const path = usePathname();
  if (HIDDEN.some((p) => path.startsWith(p))) return null;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-stone-200 bg-white md:flex">
        <div className="px-5 pt-5 pb-6"><Brand /></div>
        <nav className="flex-1 space-y-0.5 px-3 text-sm" aria-label="Main">
          {NAV.map((n) => {
            const link = (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active(n.href) ? "page" : undefined}
                className={`flex items-center gap-3 rounded-md px-3 py-2 transition-colors ${active(n.href) ? "bg-emerald-50 font-medium text-emerald-900" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"}`}
              >
                <Icon name={n.icon} />
                {n.label}
              </Link>
            );
            return n.href === "/insights" ? <InsightsPeek key={n.href}>{link}</InsightsPeek> : link;
          })}
        </nav>
        <div className="border-t border-stone-200 px-5 py-4 text-sm">{user}</div>
      </aside>

      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Brand />
          <div className="text-xs">{user}</div>
        </div>
        <nav className="grid grid-cols-4 gap-1 px-2 pb-2 text-xs" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={`flex flex-col items-center gap-1 rounded-md py-1.5 ${active(n.href) ? "bg-emerald-50 font-medium text-emerald-900" : "text-stone-600"}`}
            >
              <Icon name={n.icon} />
              {n.short}
            </Link>
          ))}
        </nav>
      </header>
    </>
  );
}
