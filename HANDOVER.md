# TrueMargin: handover

Profit analytics for UK hospitality (cafés, restaurants, bars, takeaways), built for the Accelerate ME hackathon (Manchester). Judging is 60% real users and paying customers, 40% execution, scalability and innovation. The product was called ProfitLens until 6 Dec 2026; internal names (Vercel project, storage bucket, local folder) still say `profitlens`.

Owners drop in every export they already have (till, rota, payroll, supplier invoices, stock takes, recipes, bookings, delivery and card statements, bank or Xero, cash-ups, reviews), in any layout, CSV or Excel. TrueMargin recognises each file and builds:

- a full restaurant profit & loss, every line marked as from the owner's file, worked out, or estimated
- the costs that never appear on a bill (no-shows, idle staff hours, supplier price rises, waste, the owner's unpaid time)
- menu engineering per dish, with suggested prices
- a weekly action plan ranked by £/month
- a 14-day demand forecast using the venue's own weather, holidays and occasions, with a rota built from it

| | |
|---|---|
| Live site | https://truemargin-eosin.vercel.app (the old https://profitlens-eosin.vercel.app still works) |
| Code | https://github.com/shafian7/Accelerate-Me-Hackathon (branch `main`; the code sits at the repo root) |
| Local folder | `C:\profitlens` (a git repo whose `origin` is the GitHub repo above) |

---

## 1. Current state (as of 6 Dec 2026)

Everything below is deployed to production and pushed to `main`.

### Public site (no account needed)
The website is the front door for everyone, signed in or not (`src/proxy.ts` only sends signed-in owners on from `/login`).
- **`/`**: the landing page.
  - Top bar: Product, How it works, Demos, Pricing, **Log in** (or **My workspace** when signed in), and a yellow **Demo →** button.
  - The hero is a dashboard drawn from the café demo's real figures.
- **`/demo`**: a picker with three demos:
  - café: 2 sites, 6 weeks, with dish costings
  - curry house: 23 months of sales plus rota, invoices, Deliveroo and card statements, bookings, cash-ups, bank statement, reviews and stock takes
  - an unfamiliar ("messy") restaurant till export plus a recipe sheet
- **`/try/[id]`**: sets the `pl_demo` cookie and opens the real app (`/workspace`) on that demo, read-only, with a yellow demo banner. **`/try/exit`** leaves the demo.
  - Demos run the real sample files through the real pipeline, in memory. Nothing is stored. The result is cached per server instance.
  - In a demo, ticking actions works but isn't saved; uploads are locked.
- **`/pricing`**: three plans, the payment-method list and a FAQ.
- **`/checkout/[plan]`**: plan picker (monthly/yearly, number of sites) next to a Stripe Payment Element (`ui_mode: "elements"`). Needs sign-in, so the purchase is linked to the account.
- **`/checkout/return`**: confirms the session with Stripe on the server, then saves `ws.billing`.
- **`/login`**: email and password sign-in or sign-up (Supabase).

### App (black sidebar; signed in, or inside a demo)
- **`/workspace`**:
  - Header: venue name, then a **card-sized upload button** (`BigUploadButton` in `src/app/(app)/workspace/page.tsx`). It is one KPI column wide and about as tall as a KPI card. When locked it is a dashed card with a lock and "Unlocks with a plan · Unlock", linking to `/pricing`; in a demo the link first leaves the demo. Once paid it is a yellow card linking to `/upload`. The smaller `UploadButton` is still used in "Your data" and "Upload the missing week".
  - KPI cards for last week, then **"Do this week"**: the top three actions.
  - Freshness status, data-type tiles, weekly trend, leaks then vs now, "Your data", settings, benchmarks and sample downloads.
- **`/actions`**: the action plan.
  - Every finding (P&L, menu, forecast, ONS inflation, missing data) as one instruction with £/month, "from your data" or "estimate", effort, and a deadline for dated items. Legal risks first (pay below the National Living Wage), missing data last.
  - Done / Not for us, saved in `ws.actions` (`/api/actions`).
  - "What the market is doing": ONS CPI for food and for restaurants & cafés.
  - Coverage panel: which of the 13 data types are in and what each missing one unlocks.
  - **Venue form** (`/api/venue`): postcode (looked up on postcodes.io), seats, opening hours, owner's unpaid hours, Employment Allowance, near a university. The postcode moves weather, bank holidays, school holidays and daylight to the venue.
- **`/pnl`**: profit & loss for an average month.
  - Sales by channel → cost of goods → gross profit → people → prime cost → premises, utilities, fees, kitchen & floor, compliance, marketing → EBITDA → finance → net profit → profit after paying the owner's hours at the NLW.
  - Hidden costs, key numbers (prime cost, food cost, labour, SPLH, covers, spend per head, RevPASH, table turns, break-even covers, no-show rate, card fee, delivery take, cash variance, rating), the real cost of the team, unsorted bank lines and cross-checks ("your bank shows more energy than the overheads sheet").
- **`/menu`**: menu engineering per menu section (Stars, Workhorses, Hidden gems, Cut candidates), GP per dish and suggested prices.
- **`/insights`**: the full analysis (leaks, profit by hour, by site, overheads, stock & waste, marketing, menu, delivery apps).
- **`/forecast`**: forecast & staffing, owner events (plain English, parsed by AI), and "How last week's forecast did".
- **`/upload`**: the multi-file drop zone.
  - Any number of files at once: `.csv .tsv .txt .xlsx .xls .xlsm .xlsb .ods`. Excel is read in the browser with SheetJS; every sheet becomes its own import, and date cells are rewritten as ISO dates.
  - Files are gzipped in the browser (about 40 MB of CSV fits the 4 MB request limit); bigger files are split into parts that repeat the header.
  - Each file is imported straight away when the match is confident and clean; otherwise it waits in the list with **Check & import**, which opens the column review.
  - **Locked until a plan is paid** (and always in demos): the page shows the unlock card, and the upload APIs return 402.
- **`/billing`**: the current plan, its live status from Stripe, and **Manage billing** (Stripe customer portal).

### What the importer understands
- **13 data types** (`src/lib/canonical.ts`): sales, shifts, overheads, purchases & waste, marketing, recipes & dish costs, stock takes, bookings, payouts & fees (delivery apps, card processors, booking platforms), payroll, cash-ups, bank & accounts, reviews.
- **Messy layouts** (`src/lib/layout.ts`, runs before anything else): UTF-16 and Windows-1252 files, `; \t |` delimiters, report titles above the table, two-line headers, total and footer rows, Excel serial dates, European decimals, and wide layouts (days or months as columns: weekly rotas, a P&L by month) turned into rows.
- **Detection** (`src/lib/suggest.ts`): header synonyms plus value signatures and filename hints; the layout hint wins ties. 31 real-world-style files are detected correctly in the tests.

### Cost model and public data
- `src/lib/costModel.ts`: about 45 cost lines with supplier/keyword rules (British Gas → energy, PRS/PPL → music licence, Brakes/Bidfood/Makro → food, NNDR → rates…), plus **2026/27 UK employer rules, checked on GOV.UK**: employer NI 15% above £96/week, Employment Allowance £10,500, National Living Wage £12.71, auto-enrolment pension 3% between £120 and £967/week (trigger £192/week), holiday accrual 12.07%.
- `src/lib/pnl.ts`: cost of goods from stock takes + purchases, else purchases, else item costs, else bank, else a benchmark estimate (never two at once). Labour from payroll only when it covers at least 60% of the rota's pay; otherwise from the rota with NI, pension and holiday worked out.
- `src/lib/context.ts` (all free and keyless, cached in memory, with fallbacks): postcodes.io (only the postcode is sent), GOV.UK bank holidays per nation, ONS CPI series `d7g8` (food) and `d7ja` (restaurants & cafés).
- `src/lib/calendar.ts`: Easter, Mother's/Father's Day, Valentine's, Pancake Day, Black Friday, Burns Night (Scotland), St Patrick's (NI), Lunar New Year, Ramadan/Eid/Diwali, school holidays per nation, Dry January, daylight hours. These feed the forecast model.

### Theme
- Yellow `#ffd400` (`brand`) and black `#0b0b0b` (`ink`), plus `brand-soft` and `brand-dark`, defined in `src/app/globals.css` under `@theme`.
- CSS classes: `.btn` (black), `.btn-accent` (yellow), `.btn-ghost`, `.link`, `.card`, `.label`, `.pill`.
- Green and red are kept only for meaning (good or bad), never as brand colours.

---

## 2. Tech stack and gotchas

- **Next.js 16.5** (App Router, `cacheComponents`). This is **not** the Next.js you may know: read `node_modules/next/dist/docs/` and `AGENTS.md` first. Key points:
  - Dynamic data needs `<Suspense>` plus `await connection()`.
  - `PageProps<"/route">` and `LayoutProps` are global types; `params` and `searchParams` are Promises.
  - Run `npx next typegen` after adding routes.
  - `src/proxy.ts` replaces middleware. New app pages must be added to its `DEMO_OK` list or demo visitors are sent to log in.
  - `usePathname()` and `new Date()` in client components must sit inside `<Suspense>`.
- **Route groups**: `src/app/(site)/` (public layout: top bar and footer) and `src/app/(app)/` (sidebar). The root `layout.tsx` contains only `<html>` and `<body>`.
- **Supabase**:
  - `@supabase/ssr` 0.12 and `@supabase/supabase-js` 2.120. Only the **publishable** key is used.
  - Table `public.workspaces` (owner uuid, doc jsonb, version for optimistic locking), protected by row-level security.
  - Private storage bucket `profitlens`: `<uid>/raw/<id>.csv` and `<uid>/records/<id>.json.gz`. Records are gzipped JSON, so new data types needed no database migration.
  - Schema file: `supabase/schema.sql`, already run on the live project.
- **Local mode**: when the Supabase variables are empty, there are no accounts and a single workspace is stored in `./data` (or `DATA_DIR`).
- **Stripe**: `stripe` 23.2 (API `2026-11-18.endive`), `@stripe/stripe-js` 10, `@stripe/react-stripe-js` 8. Checkout Session with `ui_mode: "elements"` and our own page; prices are created inline with `price_data`.
- **SheetJS**: installed from the official CDN tarball, pinned: `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (the npm `xlsx` package is outdated). Loaded only in the browser when an Excel file is dropped.
- **AI (optional)**: the Anthropic API maps columns in unfamiliar files and parses owner events. Only column names, 5 sample values per column and event notes are sent. Set `PROFITLENS_AI=off` to disable.
- **Vercel**:
  - Hobby plan, team `seungjulee077-7290`, project `profitlens`, region `lhr1`.
  - Domains: `truemargin-eosin.vercel.app` (added 6 Dec) and `profitlens-eosin.vercel.app`; both follow every production deploy.
  - Deploy with `npx.cmd --yes vercel@latest deploy --prod --yes`. Use `npx.cmd`; don't change the PowerShell execution policy.
  - The request body limit is about 4.5 MB, hence the browser gzip and splitting.
- **Windows editing gotchas**: many files are CRLF, so scripted string replacements written with `\n` silently miss; shell heredocs can turn `\b`, `\t`, `\r` in regexes into control characters (this had broken several regexes in `analytics.ts` and `csv.ts`, now fixed). Prefer an editor or a script file.

### Key files
| Area | File |
|---|---|
| Store, two backends (local / Supabase) | `src/lib/store.ts` |
| Data types | `src/lib/canonical.ts` |
| File → records | `src/lib/layout.ts`, `csv.ts`, `suggest.ts`, `templates.ts`, `mapping.ts`, `importer.ts`, `ai.ts` |
| Weekly history merge (newest upload wins per day+site) | `src/lib/history.ts` |
| Cost model, P&L, menu, actions | `src/lib/costModel.ts`, `pnl.ts`, `menu.ts`, `actions.ts`, `foundry.ts` (loads them for the pages) |
| Venue and public data | `src/lib/venue.ts`, `context.ts`, `calendar.ts`, `weather.ts` |
| Analysis and leaks | `src/lib/analytics.ts`, `benchmarks.ts`, `status.ts` |
| Forecast and staffing | `src/lib/forecast/engine.ts`, `gbm.ts`, `staffing.ts`, `run.ts` |
| Demos (in memory) | `src/lib/demo.ts` |
| Upload UI | `src/components/UploadQueue.tsx` (drop zone, queue), `UploadFlow.tsx` (column review) |
| Action plan UI | `src/components/ActionList.tsx`, `VenueForm.tsx`, `CoveragePanel.tsx` |
| Plans, payments, paywall | `src/lib/plans.ts`, `billing.ts`, `entitlements.ts`, `src/app/api/checkout`, `src/app/api/billing/portal` |
| Layouts and navigation | `src/app/(site)/layout.tsx`, `src/app/(app)/layout.tsx`, `src/components/AppNav.tsx`, `Logo.tsx`, `SiteAccountLink.tsx` |
| Auth | `src/proxy.ts`, `src/app/auth/*`, `src/components/LoginForm.tsx`, `UserMenu.tsx` |
| Sample data | `scripts/make-*.mjs` → `public/samples/` (`make-foundry-samples.mjs` builds the new demo files from the curry house sales) |
| Tests | `tests/` (vitest): file detection, cost maths, P&L identities, demos, calendar; fixtures in `tests/fixtures/` |

### Environment variables (`.env.local` locally, and on Vercel)
```
NEXT_PUBLIC_SUPABASE_URL=                 # set on Vercel
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=     # set on Vercel
ANTHROPIC_API_KEY=                        # optional, NOT set on Vercel
STRIPE_SECRET_KEY=                        # NOT set on Vercel (use sk_test_… first)
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=       # NOT set on Vercel (pk_test_…)
```
Never paste keys into chat or commit them. `.env*` is git-ignored except `.env.example`, which has blank values. Never use the Supabase secret key.

### Local development and checks
- `npm run dev:3002`: the normal dev server in cloud mode (uses `.env.local`, so you have to sign in).
- Local-mode preview (no login) on port 3005: `C:\.claude\launch.json` → `profitlens-local`. It runs a script from the session scratchpad that blanks the Supabase variables and sets `DATA_DIR` and `NEXT_DIST_DIR=.next-local`; recreate it if the scratchpad was wiped.
- Before shipping:
  - `npm test` (71 tests; `DEMO_OUT=<file> npx vitest run tests/demos.test.ts` writes a readable P&L and action summary for each demo)
  - `npx tsc --noEmit -p .`
  - `npx eslint src tests`
  - `NEXT_DIST_DIR=.next-build npx next build` (delete `.next-build/types` first if `tsc` reports stale routes)

---

## 3. Waiting on the owner

1. **Set up Stripe** (an account can't be created on the owner's behalf):
   1. Create an account at dashboard.stripe.com and stay in **test mode**.
   2. Put `STRIPE_SECRET_KEY` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in `.env.local` and on Vercel, then redeploy.
   3. Under Settings → Payment methods, switch on Apple Pay, Google Pay, Link, PayPal, Bacs Direct Debit and Klarna. The pricing page already lists these.
   4. Under Settings → Billing → Customer portal, click **Save** once. "Manage billing" won't work until you do.
   5. Test with card `4242 4242 4242 4242`, any future date and any CVC.
   Until then, checkout says payments aren't switched on, so uploads can't be unlocked on the live site.
2. **Supabase Auth URL configuration** (Authentication → URL Configuration):
   - Site URL: `https://truemargin-eosin.vercel.app`
   - Redirect URLs: `https://truemargin-eosin.vercel.app/auth/confirm`, `https://profitlens-eosin.vercel.app/auth/confirm` and `http://localhost:3002/auth/confirm`
   - Otherwise confirmation emails can link to the old address or localhost.
3. **Signed-in production check**: nobody has created a live account during development. Sign in and check the landing page shows **My workspace**, the action plan, P&L, Menu, the venue form, and Plan & billing.
4. **Optional**: add `ANTHROPIC_API_KEY` to Vercel so AI column mapping and event parsing work in production.
5. **Optional**: a custom domain (e.g. truemargin.co.uk) can be added in Vercel; the code needs no change because every link uses the request's own address.

---

## 4. Known limitations and next steps

- **Split uploads above ~40 MB** are tested only in code, not with a real file in the browser.
- **Named export layouts** (Toast, ResDiary, SevenRooms, Deputy, Planday, QuickBooks…) are recognised by column names but haven't been checked against real exports.
- **The same week uploaded in two different layouts is counted twice** (e.g. a Deputy timesheet and a hand-made weekly rota grid): history merges per layout, not across layouts.
- **Menu engineering needs item names on the till export**; the curry house demo has hourly sales by channel, so its Menu page is empty.
- **School holidays** are approximate per nation; religious dates are ±1 day.
- **Theft, over-portioning and lost sales** are inferred from gaps between figures, never asserted.
- **"Change plan" opens a second subscription**: plan changes should go through the Stripe portal; switching the subscription in code is still to do.
- **No Stripe webhook**: status is confirmed on return and read live on `/billing`.
- **Pricing copy**: Starter is shown as a "Founding-member price, normally £49". Review `src/lib/plans.ts` before taking real money.
- **Freshness is per data type**, not per site.
- **Not built**: password reset, multi-user workspaces, POS API integrations, a weekly "brief" written by Claude, prep and order lists from the forecast.
- **Older, separate project**: SettleUK (`C:\settleuk`) still has a pending deploy. It's unrelated to TrueMargin.

---

## 5. Pitch snippets

- One-liner: TrueMargin turns every export a hospitality business already has (till, rota, invoices, bank, delivery statements) into a full profit & loss, the hidden costs behind it, and a weekly list of what to change, ranked by the £ at stake, plus a demand forecast and the rota to match.
- Pricing:
  - Profit Leak Report: £49 one-off
  - Starter: £29 per site / month (founding price)
  - Pro: £79 per site / month

  For comparison, Nory doesn't publish prices; its own ROI calculator uses about £299 per site / month, with payroll extra at £3.50 per payslip (Dec 2026, from public comparisons; treat as indicative).

  Growth routes: EPOS app marketplaces, hospitality accountants, and benchmarks across venues.
