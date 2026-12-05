import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Sidebar } from "@/components/Sidebar";
import { UserMenu } from "@/components/UserMenu";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ProfitLens — profit analytics for UK cafés, restaurants & bars",
  description: "Upload your till, rota, overheads and marketing exports. See which hours, dishes, staff rotas and campaigns make or lose money.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full md:flex">
        <Sidebar user={<Suspense fallback={null}><UserMenu /></Suspense>} />
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 md:px-8">{children}</main>
          <footer className="mx-auto w-full max-w-6xl px-5 py-6 text-xs text-stone-500 md:px-8">
            Benchmarks are rules of thumb for UK independents — tune them for your venue. Staff names are stored only as anonymous codes.
          </footer>
        </div>
      </body>
    </html>
  );
}
