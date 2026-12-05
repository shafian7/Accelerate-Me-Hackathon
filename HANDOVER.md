# TrueMargin: handover

Profit analytics for UK hospitality (cafés, restaurants, bars, takeaways), built for the Accelerate ME hackathon (Manchester). Judging is 60% real users and paying customers, 40% execution, scalability and innovation.

Owners upload the CSV/Excel exports they already have: till, rota, overheads, marketing and supplier invoices. TrueMargin maps any layout onto one model and shows:

- money leaks in £/month
- profit by hour and by site
- a 14-day demand forecast with a rota built from it
- weekly status

| | |
|---|---|
| Live site | https://truemargin-eosin.vercel.app (the old https://profitlens-eosin.vercel.app still works) |
| Code | https://github.com/shafian7/Accelerate-Me-Hackathon (branch `main`; the code sits at the repo root) |
| Local folder | `C:\profitlens` (a git repo whose `origin` is the GitHub repo above) |

---

## 1. Current state (as of 5–6 Dec 2026)

Everything below is deployed to production and pushed to `main`, except this file.

### Public site (no account needed)
- **`/welcome`**: the landing page.
  - Top bar: Product, How it works, Demos, Pricing, Log in, and a yellow **Demo →** button.
  - The hero is a dashboard drawn from the café demo's real figures.
  - Signed-out visitors who open `/` are redirected here.
- **`/demo`**: a picker with three demos:
  - café: 2 sites, 6 weeks
  - curry house: 23 months of sales
  - an unfamiliar ("messy") restaurant till export
- **`/demo/[id]?step=1..5`**: a guided simulation in five steps:
  1. Exports read, with the matched columns
  2. Headline figures
  3. Money leaks
  4. Forecast & rota
  5. Finish, with a **Start finding margins →** button that goes to `/pricing?from=<id>`

  Demos run the real sample CSVs through the real pipeline, in memory. Nothing is stored. The result is cached per server instance.
- **`/pricing`**: three plans, the payment-method list and a FAQ.
- **`/checkout/[plan]`**: an order summary next to Stripe Embedded Checkout. It needs sign-in, so the purchase is linked to the account.
- **`/checkout/return`**: confirms the session with Stripe on the server, then saves `ws.billing`.
- **`/login`**: email and password sign-in or sign-up (Supabase).

### Signed-in app (black sidebar)
- **`/` Workspace**:
  - A header and four KPI cards: last week's sales, wages %, estimated profit (each against the week before and the 4-week average), and the next 7 days' forecast (streamed in).
  - Freshness status.
  - Data-type tiles.
  - Weekly trend charts.
  - Leaks then vs now (fixed / better / worse / new).
  - A "Your data" card listing each history's uploads and gaps.
  - Settings, benchmarks and sample downloads.
- **`/insights`**: the full analysis (leaks, profit by hour, by site, overheads, stock & waste, marketing, menu, delivery apps). Hovering **Insights** in the sidebar shows a card with the four headline figures (`/api/summary`).
- **`/forecast`**:
  - Forecast & staffing.
  - Owner events, which can be typed in plain English and parsed by AI.
  - A **"How last week's forecast did"** card comparing the forecast with actual takings.
- **`/upload`**:
  - A layout the user has already confirmed imports automatically when its errors are ≤ 2%, with Undo.
  - Otherwise the review only shows the uncertain fields; an "Advanced" section lists every column.
  - Overlapping uploads ask "updated export or another site?" only when it's ambiguous.
- **`/billing`**: the current plan, its live status from Stripe, and a **Manage billing** button that opens the Stripe customer portal.

### Theme
- Yellow `#ffd400` (`brand`) and black `#0b0b0b` (`ink`), plus `brand-soft` and `brand-dark`. They're defined in `src/app/globals.css` under `@theme`.
- CSS classes: `.btn` (black), `.btn-accent` (yellow), `.btn-ghost`, `.link`, `.card`, `.label`, `.pill`.
- Green and red are kept only for meaning (good or bad), never as brand colours.

---

## 2. Tech stack and gotchas

- **Next.js 16.5** (App Router, `cacheComponents`). This is **not** the Next.js you may know: read `node_modules/next/dist/docs/` and `AGENTS.md` first. Key points:
  - Dynamic data needs `<Suspense>` plus `await connection()`.
  - `PageProps<"/route">` and `LayoutProps` are global types; `params` and `searchParams` are Promises.
  - Run `npx next typegen` after adding routes.
  - `src/proxy.ts` replaces middleware.
  - `error.tsx` receives `{ error, retry }`.
  - `usePathname()` and `new Date()` in client components must sit inside `<Suspense>`, or the build reports a blocking-prerender error. That's why layouts are split into route groups.
- **Route groups**:
  - `src/app/(site)/` holds the public layout: top bar and footer.
  - `src/app/(app)/` holds the app layout: sidebar, with `AppNav` reading `usePathname` inside Suspense.
  - The root `layout.tsx` contains only `<html>` and `<body>`.
- **Supabase**:
  - Packages: `@supabase/ssr` 0.12 and `@supabase/supabase-js` 2.120. Only the **publishable** key is used.
  - Table `public.workspaces` (owner uuid, doc jsonb, version for optimistic locking), protected by row-level security.
  - Private storage bucket `profitlens`: `<uid>/raw/<id>.csv` and `<uid>/records/<id>.json.gz`.
  - Schema file: `supabase/schema.sql`. It is safe to re-run and was **already run** on the live project, including the `grant … to authenticated` line. Without that line, every page failed with "permission denied for table workspaces".
- **Local mode**: when the Supabase variables are empty, there are no accounts and a single workspace is stored in `./data` (or `DATA_DIR`).
- **Stripe**:
  - Packages: `stripe` 23.2 (API `2026-11-18.endive`), `@stripe/stripe-js` 10, `@stripe/react-stripe-js` 8.
  - **Embedded Checkout uses `ui_mode: "embedded_page"`** (the new name in this API version, not `"embedded"`).
  - Prices are created inline with `price_data`, so no products need setting up in Stripe.
  - Subscriptions let the buyer set the number of sites (1–20).
  - Payment methods are dynamic: whatever is switched on in the Dashboard.
- **AI (optional)**: the Anthropic API is used for mapping columns in unfamiliar files and for parsing owner events. Only column names, 5 sample values per column and owner event notes are sent.
- **Vercel**:
  - Hobby plan, team `seungjulee077-7290`, project `profitlens`, region `lhr1` (`vercel.json`).
  - Deploy with `npx.cmd --yes vercel@latest deploy --prod --yes`. Use `npx.cmd`; don't change the PowerShell execution policy.
  - Logs are kept for only about 30 minutes: `vercel logs --since 30m --json`.
  - The request body limit is about 4.5 MB, so uploads are capped at 4 MB.
  - On Vercel the demo reads `public/samples` by fetching them over HTTP (`VERCEL_PROJECT_PRODUCTION_URL`).

### Key files
| Area | File |
|---|---|
| Store, two backends (local / Supabase) | `src/lib/store.ts` |
| CSV → canonical records | `src/lib/csv.ts`, `suggest.ts`, `templates.ts`, `mapping.ts`, `importer.ts` |
| Weekly history merge (newest upload wins per day+site) | `src/lib/history.ts` |
| Freshness, weekly figures, comparisons, progress | `src/lib/status.ts` |
| Analysis and leaks | `src/lib/analytics.ts`, `benchmarks.ts` |
| Forecast and staffing | `src/lib/forecast/engine.ts`, `gbm.ts`, `staffing.ts`, `run.ts`; `src/lib/weather.ts` |
| Demos (in memory) | `src/lib/demo.ts` |
| Plans and Stripe | `src/lib/plans.ts`, `src/lib/billing.ts`, `src/app/api/checkout`, `src/app/api/billing/portal` |
| Layouts and navigation | `src/app/(site)/layout.tsx`, `src/app/(app)/layout.tsx`, `src/components/AppNav.tsx`, `Logo.tsx` |
| Auth | `src/proxy.ts`, `src/app/auth/*`, `src/components/LoginForm.tsx`, `UserMenu.tsx` |
| Sample data generators | `scripts/make-*.mjs` → `public/samples/` |

### Environment variables (`.env.local` locally, and on Vercel for production, preview and development)
```
NEXT_PUBLIC_SUPABASE_URL=                 # set
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=     # set
ANTHROPIC_API_KEY=                        # optional, NOT set on Vercel yet
STRIPE_SECRET_KEY=                        # NOT set yet (use sk_test_… first)
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=       # NOT set yet (pk_test_…)
```
Never paste keys into chat or commit them. `.env*` is git-ignored except `.env.example`, which has blank values. Never use the Supabase secret key.

### Local development
- `npm run dev:3002`: the normal dev server in cloud mode (uses `.env.local`, so you have to sign in).
- Local-mode preview (no login) on port 3005: `C:\.claude\launch.json` → `profitlens-local`.
  - It runs a script from the session scratchpad that blanks the Supabase variables and sets `DATA_DIR` and `NEXT_DIST_DIR=.next-local`.
  - The scratchpad can be wiped, so recreate the script if it's gone.
- Builds: `NEXT_DIST_DIR=.next-build npx next build`, so the build doesn't clash with the running dev server.
- If `tsc` reports stale route errors, delete `.next-build/types`.
- Checks before shipping: `npx tsc --noEmit -p .`, `npx eslint src --max-warnings=0`, then a build.

---

## 3. Waiting on the owner

1. **Set up Stripe** (an account can't be created on the owner's behalf):
   1. Create an account at dashboard.stripe.com and stay in **test mode**.
   2. Put `STRIPE_SECRET_KEY` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in `.env.local`. They then need adding to Vercel and a redeploy.
   3. Under Settings → Payment methods, switch on Apple Pay, Google Pay, Link, PayPal, Bacs Direct Debit and Klarna. The pricing page already lists these.
   4. Under Settings → Billing → Customer portal, click **Save** once. "Manage billing" won't work until you do.
   5. Test with card `4242 4242 4242 4242`, any future date and any CVC.
2. **Supabase Auth URL configuration**:
   - Site URL: `https://truemargin-eosin.vercel.app`
   - Redirect URLs: `https://truemargin-eosin.vercel.app/auth/confirm` and `http://localhost:3002/auth/confirm`
   - Otherwise, confirmation emails link to localhost. Alternatively, turn off "Confirm email".
3. **Signed-in production check**: nobody has created a live account during development. Sign in and check:
   - the black sidebar
   - the KPI cards
   - the Insights hover card
   - Plan & billing
   - the forecast check card
4. **Optional**: add `ANTHROPIC_API_KEY` to Vercel so AI column mapping and event parsing work in production. (Offered earlier: make the AI provider configurable, e.g. Qwen. Not started.)

---

## 4. Known limitations and next steps

- **Payment doesn't unlock anything**: every feature is open to everyone. Billing is recorded in `ws.billing` but nothing checks it yet.
- **"Change plan" opens a second subscription**: it goes to pricing and starts another checkout instead of changing the existing one. The checkout page warns the user. Plan changes should go through the Stripe portal; switching the subscription in code is still to do.
- **No Stripe webhook**: the status is confirmed on return and read live on `/billing`. A server-side webhook would need a Supabase service-role key or a separate table, because row-level security blocks writes without the user's session.
- **Pricing copy**: Starter is shown as a "Founding-member price, normally £49". Review the plan wording in `src/lib/plans.ts` before taking real money.
- **Freshness is per data type**: it isn't per site, so one site falling behind can be hidden by another being up to date.
- **Weather**: the forecast uses Manchester weather for every venue.
- **Not built**: password reset, multi-user workspaces, POS integrations (Square/Lightspeed APIs).
- **Commit message wording**: commit `d89257b` says it adds the Insights hover card, but that card was actually in the first commit. Only the message is wrong; the code is fine.
- **Older, separate project**: SettleUK (`C:\settleuk`) still has a pending deploy. It's unrelated to TrueMargin.

---

## 5. Pitch snippets

- One-liner (a summary written for this handover; the exact wording used in the letter of intent may differ): TrueMargin turns the till, rota and invoice exports a hospitality business already has into a weekly list of where it is losing money, with the £ at stake and what to change, plus a demand forecast and the rota to match.
- Pricing:
  - Profit Leak Report: £49 one-off
  - Starter: £29 per site / month (founding price)
  - Pro: £79 per site / month

  Growth routes: EPOS app marketplaces, hospitality accountants, and benchmarks across venues.
