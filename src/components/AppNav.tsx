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
  card: <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 3h18M7 15h3" />,
  play: <path d="M8 5.5v13l10-6.5z" />,
  check: <path d="M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11" />,
  pnl: <path d="M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1zm2 5h6m-6 4h6m-6 4h3" />,
  menu: <path d="M5 3v8a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3M7 3v18m10-18c-1.7 0-3 2-3 5s1.3 5 3 5v8" />,
};

const NAV = [
  { href: "/workspace", label: "Workspace", short: "Home", icon: "home" },
  { href: "/actions", label: "Action plan", short: "Actions", icon: "check" },
  { href: "/pnl", label: "Profit & loss", short: "P&L", icon: "pnl" },
  { href: "/menu", label: "Menu", short: "Menu", icon: "menu" },
  { href: "/insights", label: "Insights", short: "Insights", icon: "chart" },
  { href: "/forecast", label: "Forecast & staffing", short: "Forecast", icon: "forecast" },
  { href: "/upload", label: "Import data", short: "Import", icon: "upload" },
  { href: "/billing", label: "Plan & billing", short: "Plan", icon: "card" },
];

export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

const isActive = (path: string | null, href: string) => path !== null && path.startsWith(href);

/** Sidebar links. Without `path` (while the URL streams in) nothing is highlighted. */
export function SidebarLinks({ path = null }: { path?: string | null }) {
  return (
    <>
      {NAV.map((n) => {
        const on = isActive(path, n.href);
        const link = (
          <Link
            key={n.href}
            href={n.href}
            aria-current={on ? "page" : undefined}
            className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors ${on ? "bg-white/10 font-medium text-white" : "text-stone-400 hover:bg-white/5 hover:text-white"}`}
          >
            {on && <span className="absolute top-2 bottom-2 left-0 w-1 rounded-r bg-brand" aria-hidden />}
            <Icon name={n.icon} />
            {n.label}
          </Link>
        );
        return n.href === "/insights" ? <InsightsPeek key={n.href}>{link}</InsightsPeek> : link;
      })}
    </>
  );
}

export function MobileLinks({ path = null }: { path?: string | null }) {
  return (
    <>
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={isActive(path, n.href) ? "page" : undefined}
          className={`flex flex-col items-center gap-1 rounded-md py-1.5 ${isActive(path, n.href) ? "bg-brand font-semibold text-ink" : "text-stone-400"}`}
        >
          <Icon name={n.icon} />
          {n.short}
        </Link>
      ))}
    </>
  );
}

export const ActiveSidebarLinks = () => <SidebarLinks path={usePathname()} />;
export const ActiveMobileLinks = () => <MobileLinks path={usePathname()} />;
