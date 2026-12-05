# ProfitLens — profit analytics for UK cafés, restaurants & bars

Upload the exports a hospitality venue already has (till/EPOS, rota/timesheets, supplier invoices/waste log, an overheads sheet, marketing spend) in **any CSV layout**. ProfitLens maps them onto one data model and shows:

- **Profit by hour**: a weekday × hour heatmap for each site. It counts sales minus stock, wages and a share of overheads.
- **Money leaks** with £/month at stake:
  - trading windows that lose money
  - overstaffed hour slots
  - discount codes that aren't part of any campaign
  - refunds
  - delivery-app commission
  - thin-margin dishes
  - loss-making campaigns
  - unmeasurable marketing
  - overheads above typical levels
  - stock waste and supplier price rises
- **Overheads**: monthly cost of each bill, its % of sales, and break-even sales.
- **Marketing performance**: promo codes matched to till sales, giving uses, attributed sales, return and cost per customer for each campaign.
- **Menu & delivery**: food vs drinks mix, best and slow sellers, delivery share, and how much each £10 keeps on the apps vs in-house.
- **Stock & waste**: real food cost from invoices, spend by category and supplier, most-wasted items, and unit-price rises per supplier.
- **Forecast & staffing** (`/forecast`): demand for the next 14 days (or any date you plan ahead for), with a likely range, reasons, weather and a recommended hour-by-hour rota compared with the usual one. Owners can add what only they know ("Eid is Wednesday, not Tuesday", "closed on the 24th"), typed in plain English or through a form.

## Run

```powershell
npm install
npm run dev
```

Open http://localhost:3000 (in cloud mode, create an account first) and pick a demo: **café** (2 sites, 6 weeks; good for Insights) or **curry house** (23 months of hourly sales; good for Forecast). Or go to **Import data** and upload any file in `public/samples/`.

Regenerate the samples (seeded, so the output is the same every run): `node scripts/make-samples.mjs`, `node scripts/make-curry-sample.mjs` (fetches real Manchester weather from Open-Meteo), `node scripts/make-stock-samples.mjs`.

### Accounts and cloud storage (optional)

Without settings, ProfitLens runs in **local mode**: a single workspace stored in `./data` and no login. To turn on accounts, so each venue signs up and gets its own private workspace:

1. Create a Supabase project. Open its SQL Editor, paste in `supabase/schema.sql` and run it.
2. Copy `.env.example` to `.env.local`. Fill in the Project URL and the **publishable** key (Project Settings → API Keys). The secret key isn't needed.
3. In Supabase, go to Authentication → URL Configuration. Set the Site URL to the app's address and add `<app address>/auth/confirm` to the redirect URLs. To let people in without confirming their email first (handy for a demo), turn off Authentication → Sign In / Providers → Email → "Confirm email".

How the data is stored:
- Each account has one row in `workspaces` (settings, uploads, datasets and saved mappings as JSON). The row has a version number, so two saves at the same moment can't overwrite each other.
- Raw CSVs and the imported records (gzipped) are in a private `profitlens` storage bucket, under a folder named after the user's id.
- Row-level security limits every query and file to the signed-in user.
- `src/proxy.ts` refreshes the session on each request, sends signed-out visitors to `/login`, and answers API calls from signed-out visitors with 401.

### AI column mapping (optional)

Files in an unknown layout get a mapping suggestion from Claude (`claude-opus-5-5`). Without credentials, the built-in rules take over and everything else works the same. To turn the AI on:

```powershell
ant auth login   # or set ANTHROPIC_API_KEY
```

The only things sent to Claude are the column names and up to 5 example values per column; the file itself is never sent. On the Forecast page, the owner's own note about upcoming events is sent so Claude can turn it into dates (the owner reviews them before saving). Claude never produces the forecast numbers. Set `PROFITLENS_AI=off` to disable the AI completely.

## How the mapping engine works

1. **Profile** (`src/lib/csv.ts`): parse the CSV and detect each column's kind (datetime/date/time/money/number/duration/text), the date order (UK d/m/y by default) and sample values.
2. **Suggest**, in priority order:
   1. **Template** (`templates.ts`): the header fingerprint matches a saved mapping (Jaccard ≥ 0.8). This can be a built-in one (Square item sales, Deputy timesheets) or one the owner saved. No AI is used.
   2. **AI** (`ai.ts`): Claude structured output, validated against the real column names.
   3. **Rules** (`suggest.ts`): synonym and type scoring, combining separate date and time columns, and a fallback that picks a column by type alone.
3. **Confirm** (`/upload`): the owner reviews each field with its confidence and reason, then sees plain-English totals ("£X net sales from … — about £Y a day. Does this look right?") and any row errors before anything is saved.
4. **Execute** (`mapping.ts`): the saved `MappingSpec` is declarative and deterministic. It handles £ and commas, negatives in brackets, VAT-inclusive amounts, overnight shifts, hours ⇄ end time, annual/quarterly/weekly bills converted to monthly, and anonymised staff names.
5. **Analyse** (`analytics.ts`): reads only the canonical `sale / shift / cost / marketing` records. Each detector declares which data it needs, and stays "locked" until that data is imported.

## How the demand forecast works (`src/lib/forecast/`)

- **Target**: daily net sales ÷ the venue's recent level (mean of days t−42…t−14), on a log scale. Every input is known at least 14 days ahead, so the same model forecasts the whole fortnight.
- **Inputs**:
  - **Day**: weekday and season.
  - **Calendar** (`calendar.ts`): bank holidays (gov.uk); days around Eid al-Fitr and Eid al-Adha; Ramadan; Diwali; Christmas; Manchester university terms; and paydays.
  - **Weather** (`weather.ts`): Open-Meteo, the archive for the past and the 16-day forecast ahead.
  - **History**: recent weekday-level stats.
- **Three models compete** (`engine.ts`):
  - **Naive**: the same weekday over the last few weeks.
  - **Pattern**: weekday index × the recent level.
  - **ML**: gradient-boosted regression trees (`gbm.ts`, pure TypeScript), trained on the venue's own history. It needs about 120 usable days.
  - A rolling backtest (4 unseen fortnights) scores each model by WAPE, and the most accurate one is used. The p10–p90 range comes from that model's backtest errors.
- **Rare events** (Eid, Diwali, Boxing Day…) are too infrequent for any model. An event layer instead measures how far each model was off on past occurrences and corrects by that ratio, shrunk towards 1 when there are few examples. An owner can tag a date "like past Eid" to move the event (moon sighting).
- **Hourly shape and channels** come from similar past days; Eid days use past Eids, and Ramadan days use Ramadan.
- **Staffing** (`staffing.ts`):
  - Staff needed each hour = max(minimum crew, ⌈expected sales ÷ sales-per-staff-hour⌉). Both values are the owner-editable benchmarks.
  - "On call" is flagged when the busy end of the range needs one more person.
  - Hours are layered into shifts of 3–8 hours and compared with the last 28 days of the real rota.

## Assumptions to check before relying on the numbers

- The venue-type benchmarks (stock %, wage %, sales per staff hour, minimum crew) and the overhead "rules of thumb" are starting points for UK independents. Owners should tune them.
- Delivery commission is estimated at 30% of app order value; for exact figures, import the platform payout report.
- Stock cost comes from item costs if the till exports them; otherwise from supplier invoices (purchases ÷ sales over the same period); otherwise it is estimated from the venue type.
- Religious festival and university term dates are approximate (±1 day for moon sighting); owners can correct them on the Forecast page. The ML model needs ~4+ months of daily history; with less, the simpler models are used automatically. The demo curry house's event effects are invented (its weather is real).
- "Real-time" means as fresh as the last import. Live figures need a POS API connection (e.g. Square), which isn't built yet.
- Built-in templates are modelled on typical Square and Deputy exports. Verify them against real exports.
- Local mode stores data in `./data`, and that data won't persist on Vercel. Use cloud mode (Supabase) for anything hosted. The weather cache is per server, and simply re-downloads when the disk is read-only.
