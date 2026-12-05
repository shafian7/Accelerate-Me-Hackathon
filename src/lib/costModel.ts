import type { PayrollRecord, ShiftRecord } from "./canonical";

/**
 * Every cost a UK restaurant carries, on paper and off it, as one taxonomy. Overhead
 * sheets, bank/accounts exports, stock purchases and payout statements are all sorted
 * into these lines, so the P&L can show each one and say where the number came from.
 */

export type CostGroup =
  | "cogs"
  | "labour"
  | "occupancy"
  | "utilities"
  | "fees"
  | "operations"
  | "compliance"
  | "marketing"
  | "finance"
  | "other";

export const GROUP_LABELS: Record<CostGroup, string> = {
  cogs: "Cost of goods",
  labour: "People",
  occupancy: "Premises",
  utilities: "Utilities",
  fees: "Fees & commissions",
  operations: "Running the kitchen & floor",
  compliance: "Licences, compliance & advisers",
  marketing: "Marketing",
  finance: "Finance costs",
  other: "Other / not yet sorted",
};

export interface CostLineDef {
  id: string;
  group: CostGroup;
  label: string;
  /** Matched against category / description / supplier / account text. Order matters: specific first. */
  match?: RegExp;
  /** Can the operator change it week to week? (Rent can't; waste can.) */
  controllable: boolean;
  /** Rule-of-thumb ceiling as a share of net sales, where one is commonly used. */
  maxPct?: number;
  tip?: string;
}

export const COST_LINES: CostLineDef[] = [
  // Not costs at all: pass-through tax, money moving between own accounts, owner drawings.
  { id: "ignore-tax", group: "other", label: "VAT / corporation tax (not an operating cost)", match: /\bvat\b.*(payment|return|hmrc)|hmrc vat|corporation tax|\bct600\b/i, controllable: false },
  { id: "ignore-transfer", group: "other", label: "Transfers, drawings & dividends (not an operating cost)", match: /transfer (to|from)|own account|internal transfer|savings|drawings|director'?s? loan|dividend|\bto (savings|reserve)\b/i, controllable: false },

  // Cost of goods
  { id: "cogs-packaging", group: "cogs", label: "Takeaway packaging", match: /packaging|containers?\b|cups?\b|lids?\b|napkins|disposables|vegware|foil|cling ?film|takeaway bags|paper bags/i, controllable: true, maxPct: 0.04, tip: "Charge for packaging on delivery menus or switch to cheaper stock items." },
  { id: "cogs-drink", group: "cogs", label: "Drinks stock", match: /drinks?\b|beverage|wine|beer|lager|spirits?|brewery|cider|matthew clark|bibendum|enotria|liberty wines|coca.?cola|britvic|soft drinks|bar stock|carlsberg|heineken|molson|diageo|coffee beans|roaster|\btea\b|milk/i, controllable: true },
  { id: "cogs-food", group: "cogs", label: "Food stock", match: /food|meat|butcher|poultry|chicken|lamb|beef|fish|seafood|veg|produce|fruit|dairy|cheese|bakery|bread|dry (store|goods)|spice|rice|flour|oil\b|brakes|bidfood|booker|sysco|3663|costco|makro|cash ?(&|and) ?carry|jj foods?|hanover|fresh direct|wholesale|grocer|ingredients?|cost of sales|\bcos\b|cost of goods|purchases/i, controllable: true },

  // People
  { id: "labour-agency", group: "labour", label: "Agency & temp staff", match: /agency|temp(orary)? staff|staffing|indeed flex|coople|stint|temper\b|catering staff/i, controllable: true, tip: "Agency hours cost about a third more than your own staff; plan cover from the forecast instead." },
  { id: "labour-pension", group: "labour", label: "Employer pension", match: /pension|\bnest\b|peoples pension|smart pension|now: ?pensions/i, controllable: false },
  { id: "labour-paye", group: "labour", label: "PAYE & employer NI paid to HMRC", match: /hmrc (paye|ni|cumbernauld|shipley)|\bpaye\b|national insurance|\bnic\b/i, controllable: false },
  { id: "labour-training", group: "labour", label: "Recruitment & training", match: /recruit|job ad|indeed|caterer\.com|hospitality jobs|training|course|food hygiene cert|wset|induction/i, controllable: true },
  { id: "labour-uniform", group: "labour", label: "Uniforms", match: /uniform|chef whites|aprons?\b/i, controllable: true },
  { id: "labour-wages", group: "labour", label: "Wages & salaries", match: /salar|wages|payroll|net pay|staff pay/i, controllable: true },

  // Premises
  { id: "occ-rates", group: "occupancy", label: "Business rates", match: /business rates|\bn?ndr\b|non.?domestic rates|\brates\b|council tax/i, controllable: false, maxPct: 0.04 },
  { id: "fin-lease", group: "finance", label: "Equipment leases & hire purchase", match: /equipment lease|hire purchase|\bhp\b agreement|leasing|lease rental|asset finance|coffee machine lease|dishwasher rental|glasswasher rental/i, controllable: false },
  { id: "occ-rent", group: "occupancy", label: "Rent & service charge", match: /\brent\b|landlord|\blease\b|properties|estates|property (management|services)|service charge.*(landlord|building)/i, controllable: false, maxPct: 0.1, tip: "Rent above about 10% of sales is hard to trade through: push for a turnover-linked deal at the next review." },
  { id: "occ-insurance", group: "occupancy", label: "Insurance", match: /insur|hiscox|\baxa\b|aviva|zurich|simply business|ageas|qbe|markel/i, controllable: false, maxPct: 0.015 },
  { id: "occ-repairs", group: "occupancy", label: "Repairs & maintenance", match: /repair|maintenance|plumb|electrician|handyman|engineer|refrigeration|extraction|duct clean|gas safe|call.?out|servic(e|ing) (of|to)/i, controllable: true, maxPct: 0.02, tip: "Planned servicing of fridges, extraction and dishwashers is cheaper than call-outs." },

  // Utilities
  { id: "util-energy", group: "utilities", label: "Energy (gas & electricity)", match: /energy|electric|\bgas\b|british gas|octopus|\bedf\b|e\.?on\b|scottish power|\bsse\b|\bovo\b|total ?energies|npower|light (and|&) heat|power\b|utilit/i, controllable: true, maxPct: 0.07, tip: "Switch off hobs, fryers and lights outside service, and compare business tariffs before renewal." },
  { id: "util-water", group: "utilities", label: "Water", match: /water|wave utilities|thames|united utilities|severn trent|anglian|everflow|castle water|business stream/i, controllable: true, maxPct: 0.015 },
  { id: "util-waste", group: "utilities", label: "Waste collection", match: /waste collection|biffa|veolia|suez|grundon|\bbins?\b|refuse|recycling|first mile|trade waste|oil collection|grease trap|olleco/i, controllable: true, maxPct: 0.01, tip: "Separate food waste and recycling: general waste is the most expensive stream." },
  { id: "util-telecoms", group: "utilities", label: "Phone & internet", match: /broadband|phone|\bbt\b|virgin media|vodafone|\bee\b|\bo2\b|internet|wifi|plusnet|talktalk/i, controllable: true },

  // Fees & commissions
  { id: "fee-delivery", group: "fees", label: "Delivery-app commission", match: /deliveroo|uber ?eats|just ?eat|foodhub|commission/i, controllable: true },
  { id: "fee-card", group: "fees", label: "Card processing fees", match: /card fee|merchant (fee|service)|processing fee|\bmsc\b|sumup|stripe|dojo|worldpay|paymentsense|teya|square fee|zettle|chargeback|\bpdq\b|terminal rental|barclaycard|elavon|global payments|takepayments|cardnet/i, controllable: true, tip: "Most small venues can get card fees under 1.2% blended: ask your provider for a quote matched to your average transaction." },
  { id: "fee-booking", group: "fees", label: "Booking platform fees", match: /opentable|resdiary|sevenrooms|\bresy\b|designmynight|quandoo|booking fee|cover fee/i, controllable: true },
  { id: "fee-software", group: "fees", label: "Software & subscriptions", match: /software|subscription|\bepos\b|pos system|lightspeed|square for restaurants|\btoast\b|tevalis|zonal|deputy|planday|rotacloud|7shifts|xero|quickbooks|\bsage\b|nory|tenzo|marketman|apicbase|kitchen ?cut|google workspace|microsoft|adobe|canva|website|domain|hosting|wix|squarespace|profitlens|true ?margin/i, controllable: true, maxPct: 0.02 },

  // Running the kitchen & floor
  { id: "ops-cleaning", group: "operations", label: "Cleaning & chemicals", match: /cleaning|cleaner|chemicals?|janitorial|ecolab|diversey|bunzl|hygiene/i, controllable: true },
  { id: "ops-laundry", group: "operations", label: "Laundry & linen", match: /laundry|linen|johnsons|berendsen|\belis\b|towels/i, controllable: true },
  { id: "ops-pest", group: "operations", label: "Pest control", match: /pest|rentokil|cleankill/i, controllable: false },
  { id: "ops-smallwares", group: "operations", label: "Smallwares & breakages", match: /smallwares|crockery|glassware|cutlery|nisbets|utensils|breakage|pans?\b|equipment/i, controllable: true },
  { id: "ops-consumables", group: "operations", label: "Office & consumables", match: /stationery|office|printer|till rolls?|consumables/i, controllable: true },

  // Licences, compliance & advisers
  { id: "comp-music", group: "compliance", label: "Music & TV licences (PRS/PPL, TV)", match: /\bprs\b|\bppl\b|pplprs|music licen|phonographic|tv licen|sky business|bt sport/i, controllable: false },
  { id: "comp-licence", group: "compliance", label: "Premises & alcohol licences", match: /licen[cs]e|premises|alcohol/i, controllable: false },
  { id: "comp-foodsafety", group: "compliance", label: "Food safety & audits", match: /food safety|haccp|navitas|allergen|safer food|\beho\b|inspection|fire (safety|extinguisher|alarm)|pat test/i, controllable: false },
  { id: "comp-advisers", group: "compliance", label: "Accountant, legal & advisers", match: /accountan|bookkeep|audit|payroll bureau|legal|solicitor|lawyer|consultan/i, controllable: true },
  { id: "fin-bank", group: "finance", label: "Bank charges", match: /bank charge|account fee|monthly fee|overdraft|interest charge|commission charges/i, controllable: true },

  // Marketing
  { id: "mkt", group: "marketing", label: "Marketing & advertising", match: /marketing|advert|\bads\b|facebook|\bmeta\b|instagram|google ads|tiktok|flyers?|printing|vistaprint|promo|influencer|\bpr\b|seo|photograph/i, controllable: true, maxPct: 0.05 },

  // Finance
  { id: "fin-loan", group: "finance", label: "Loan repayments & interest", match: /loan|repayment|funding circle|iwoca|bounce ?back|\bbbl\b|capital on tap|liberis|youlend|merchant cash|financ/i, controllable: false },

  { id: "other", group: "other", label: "Not yet sorted", controllable: true },
];

export const LINE = Object.fromEntries(COST_LINES.map((l) => [l.id, l])) as Record<string, CostLineDef>;

const INCOME_RE = /^(sales|revenue|turnover|takings|income)\b|\bsales\b(?! (tax|ledger))|revenue|turnover|takings|other income|tips? received|grant/i;

/** Which cost line a piece of text belongs to (null if nothing matches). */
export function classifyCost(...texts: (string | null | undefined)[]): string | null {
  const t = texts.filter(Boolean).join(" | ");
  if (!t.trim()) return null;
  for (const l of COST_LINES) if (l.match && l.match.test(t)) return l.id;
  return null;
}

/** An accounts line that is money coming in (sales, payouts), not a cost. */
export function isIncome(...texts: (string | null | undefined)[]): boolean {
  const t = texts.filter(Boolean).join(" | ");
  return INCOME_RE.test(t) && !/cost of sales|commission|fee/i.test(t);
}

/* ------------------------------------------------------------------ */
/* UK employment rules, 2026/27. Checked on gov.uk, Dec 2026:          */
/* gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027     */
/* gov.uk/government/news/national-living-wage-increases-to-1271-per-hour */
/* Auto-enrolment thresholds review 2026/27 (gov.uk).                  */
/* ------------------------------------------------------------------ */

export const UK_RULES = {
  taxYear: "2026/27",
  employerNiRate: 0.15,
  secondaryThresholdWeekly: 96,
  employmentAllowanceAnnual: 10_500,
  nationalLivingWage: 12.71, // 21 and over, from 1 April 2026
  pensionEmployerRate: 0.03,
  pensionLowerWeekly: 120, // £6,240 a year
  pensionUpperWeekly: 967, // £50,270 a year
  pensionTriggerWeekly: 192, // £10,000 a year
  /** Statutory 5.6 weeks ÷ (52 − 5.6) weeks worked, used for irregular-hours accrual. */
  holidayAccrual: 0.1207,
  sources: [
    { label: "GOV.UK – Rates and thresholds for employers 2026 to 2027", url: "https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027" },
    { label: "GOV.UK – National Living Wage increases to £12.71", url: "https://www.gov.uk/government/news/national-living-wage-increases-to-1271-per-hour" },
    { label: "GOV.UK – Automatic enrolment earnings thresholds 2026/27", url: "https://www.gov.uk/government/publications/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-202627/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-202627" },
  ],
} as const;

const isoWeek = (d: string) => {
  const t = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day);
  return t.toISOString().slice(0, 10);
};

export interface LabourCost {
  /** Pay for hours worked (before employer costs). */
  wages: number;
  employerNi: number;
  employmentAllowance: number;
  pension: number;
  holiday: number;
  total: number;
  hours: number;
  basis: "payroll" | "rota";
  /** Shifts whose pay rate is below the National Living Wage (a legal risk, not a saving). */
  belowNlw: number;
  people: number;
}

/**
 * True employment cost of the hours on the rota, per person-week: employer NI above the
 * secondary threshold (less Employment Allowance), auto-enrolment pension on qualifying
 * earnings, and holiday accrual for hourly staff. Uses the payroll file instead when there is one.
 */
export function labourCost(shifts: ShiftRecord[], payroll: PayrollRecord[], days: number, opts: { employmentAllowance: boolean; labourOncost: number }): LabourCost {
  const people = new Set<string>();
  if (payroll.length) {
    const wages = payroll.reduce((a, p) => a + p.gross, 0);
    const ni = payroll.reduce((a, p) => a + (p.employerNi ?? 0), 0);
    const pension = payroll.reduce((a, p) => a + (p.pension ?? 0), 0);
    payroll.forEach((p) => p.person && people.add(p.person));
    return { wages, employerNi: ni, employmentAllowance: 0, pension, holiday: 0, total: wages + ni + pension, hours: payroll.reduce((a, p) => a + (p.hours ?? 0), 0), basis: "payroll", belowNlw: 0, people: people.size };
  }
  // Pay per person per week (shifts without a name are treated as one person each).
  const weekly = new Map<string, number>();
  let wages = 0;
  let hours = 0;
  let belowNlw = 0;
  shifts.forEach((s, i) => {
    // Shift cost was grossed up by the import's flat on-cost only when it came from a rate.
    const pay = s.rate !== null ? s.rate * s.hours : s.cost;
    if (s.rate !== null && s.rate < UK_RULES.nationalLivingWage - 0.005 && !/apprent|under ?21|1[6-9]/i.test(`${s.role ?? ""} ${s.contract ?? ""}`)) belowNlw++;
    wages += pay;
    hours += s.hours;
    const who = s.person ?? `anon-${i}`;
    people.add(who);
    const k = `${who}|${isoWeek(s.start)}`;
    weekly.set(k, (weekly.get(k) ?? 0) + pay);
  });
  let ni = 0;
  let pension = 0;
  for (const pay of weekly.values()) {
    ni += Math.max(0, pay - UK_RULES.secondaryThresholdWeekly) * UK_RULES.employerNiRate;
    if (pay >= UK_RULES.pensionTriggerWeekly) pension += (Math.min(pay, UK_RULES.pensionUpperWeekly) - UK_RULES.pensionLowerWeekly) * UK_RULES.pensionEmployerRate;
  }
  const salaried = (s: ShiftRecord) => /salar|manager/i.test(`${s.contract ?? ""}`);
  const hourlyPay = shifts.filter((s) => !salaried(s)).reduce((a, s) => a + (s.rate !== null ? s.rate * s.hours : s.cost), 0);
  const holiday = hourlyPay * UK_RULES.holidayAccrual;
  const allowance = opts.employmentAllowance ? Math.min(ni, (UK_RULES.employmentAllowanceAnnual / 365) * days) : 0;
  return { wages, employerNi: ni, employmentAllowance: allowance, pension, holiday, total: wages + ni - allowance + pension + holiday, hours, basis: "rota", belowNlw, people: people.size };
}
