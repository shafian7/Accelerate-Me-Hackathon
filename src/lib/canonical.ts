/**
 * The canonical data model: every source is translated into these entities,
 * and all analytics read only from them.
 */

export type EntityId =
  | "sale"
  | "shift"
  | "cost"
  | "marketing"
  | "purchase"
  | "recipe"
  | "stockcount"
  | "booking"
  | "payout"
  | "payroll"
  | "cashup"
  | "ledger"
  | "review";

export type FieldType = "datetime" | "date" | "money" | "number" | "duration" | "text";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  description: string;
  synonyms: string[];
}

export interface EntityDef {
  id: EntityId;
  label: string;
  plural: string;
  description: string;
  fields: FieldDef[];
  /** Each inner array = "at least one of these fields must be mapped". */
  required: string[][];
}

export const ENTITIES: Record<EntityId, EntityDef> = {
  sale: {
    id: "sale",
    label: "Sale",
    plural: "Sales",
    description: "Money in: till (EPOS) transactions or line items, including delivery-app orders.",
    required: [["occurredAt"], ["gross", "net"]],
    fields: [
      { key: "occurredAt", label: "Date & time", type: "datetime", description: "When the sale happened", synonyms: ["date", "time", "datetime", "timestamp", "created", "sold at", "transaction date", "order date"] },
      { key: "gross", label: "Gross amount", type: "money", description: "Amount charged before discounts are removed or including VAT", synonyms: ["gross", "gross sales", "total", "price", "amount", "total collected", "sales", "value", "inc vat", "charged"] },
      { key: "net", label: "Net amount", type: "money", description: "Amount after discounts, excluding VAT", synonyms: ["net", "net sales", "ex vat", "excl vat", "net total", "revenue"] },
      { key: "vat", label: "VAT / tax", type: "money", description: "VAT or sales tax amount", synonyms: ["vat", "tax", "sales tax"] },
      { key: "discount", label: "Discount", type: "money", description: "Discount given", synonyms: ["discount", "discounts", "disc", "promo amount", "comp"] },
      { key: "refund", label: "Refund", type: "money", description: "Amount refunded", synonyms: ["refund", "refunds", "returned", "void"] },
      { key: "item", label: "Item / service", type: "text", description: "Dish, drink or product sold", synonyms: ["item", "product", "menu item", "dish", "product name", "description", "sku name"] },
      { key: "category", label: "Category", type: "text", description: "Item category", synonyms: ["category", "course", "group", "department", "menu group"] },
      { key: "orders", label: "Orders / covers", type: "number", description: "Number of orders when each row is a summary (e.g. sales by hour)", synonyms: ["orders", "no of orders", "order count", "transactions", "checks", "bills", "no of transactions"] },
      { key: "covers", label: "Covers / guests", type: "number", description: "Guests served (pax)", synonyms: ["covers", "guests", "pax", "no of guests", "party size", "people", "diners", "heads"] },
      { key: "quantity", label: "Quantity", type: "number", description: "Units sold", synonyms: ["qty", "quantity", "units", "count"] },
      { key: "cost", label: "Cost of goods", type: "money", description: "Cost of the goods sold for this line (total, not per unit)", synonyms: ["cost", "cogs", "cost of goods", "unit cost"] },
      { key: "location", label: "Location", type: "text", description: "Site, shop or branch", synonyms: ["location", "site", "branch", "store", "venue", "shop"] },
      { key: "channel", label: "Channel", type: "text", description: "Eat in, takeaway, Deliveroo, Uber Eats, Just Eat...", synonyms: ["channel", "source", "order type", "dining option", "platform", "fulfilment", "table type", "type"] },
      { key: "promoCode", label: "Promo code", type: "text", description: "Discount or promo code used (links sales to marketing)", synonyms: ["promo", "promo code", "voucher", "coupon", "discount name", "discount code", "code"] },
      { key: "receiptId", label: "Receipt / transaction ID", type: "text", description: "Unique transaction reference", synonyms: ["transaction id", "receipt", "receipt no", "order id", "bill", "bill no", "check no", "ticket", "ref", "reference", "id", "invoice"] },
      { key: "tip", label: "Tips / gratuity", type: "money", description: "Tips added by the customer (passed to staff, not revenue)", synonyms: ["tip", "tips", "gratuity", "gratuities"] },
      { key: "serviceCharge", label: "Service charge", type: "money", description: "Service charge added to the bill", synonyms: ["service charge", "service", "sc", "optional service"] },
      { key: "paymentMethod", label: "Payment method", type: "text", description: "Card, cash, Amex, voucher…", synonyms: ["payment method", "payment type", "tender", "tender type", "paid by", "card brand", "payment"] },
      { key: "table", label: "Table", type: "text", description: "Table number or name", synonyms: ["table", "table no", "table number", "table name"] },
      { key: "server", label: "Server / staff", type: "text", description: "Who took the order (stored only as an anonymous code)", synonyms: ["server", "staff", "employee", "waiter", "cashier", "operator", "clerk", "team member", "user"] },
      { key: "void", label: "Voids", type: "money", description: "Value voided after ordering", synonyms: ["void", "voids", "voided", "void amount", "deleted"] },
      { key: "comp", label: "Comps / complimentary", type: "money", description: "Value given away free (comps, staff food, wastage on the till)", synonyms: ["comp", "comps", "complimentary", "on the house", "staff meal", "free"] },
    ],
  },
  shift: {
    id: "shift",
    label: "Shift",
    plural: "Shifts",
    description: "Labour: rota or timesheet rows with start/end (or hours) and pay.",
    required: [["start"], ["end", "hours"], ["rate", "cost"]],
    fields: [
      { key: "start", label: "Shift start", type: "datetime", description: "When the shift started", synonyms: ["start", "start time", "clock in", "in", "from", "shift start", "date"] },
      { key: "end", label: "Shift end", type: "datetime", description: "When the shift ended", synonyms: ["end", "end time", "clock out", "out", "to", "finish", "shift end"] },
      { key: "hours", label: "Hours", type: "duration", description: "Paid hours (if no end time)", synonyms: ["hours", "total hours", "duration", "paid hours", "hrs"] },
      { key: "rate", label: "Hourly rate", type: "money", description: "Pay per hour", synonyms: ["rate", "pay rate", "hourly rate", "wage", "base rate"] },
      { key: "cost", label: "Shift cost", type: "money", description: "Total cost of the shift", synonyms: ["cost", "total cost", "pay", "gross pay", "labour cost", "wages"] },
      { key: "role", label: "Role", type: "text", description: "Job role or area", synonyms: ["role", "area", "position", "department", "job", "team"] },
      { key: "person", label: "Staff member", type: "text", description: "Name or ID (stored only as an anonymous code)", synonyms: ["employee", "staff", "name", "team member", "worker"] },
      { key: "location", label: "Location", type: "text", description: "Site the shift was at", synonyms: ["location", "site", "branch", "store", "venue"] },
      { key: "breakMinutes", label: "Unpaid break", type: "duration", description: "Unpaid break taken (minutes)", synonyms: ["break", "breaks", "break mins", "break minutes", "unpaid break", "meal break"] },
      { key: "contract", label: "Contract type", type: "text", description: "Employed, zero-hours, agency, salaried…", synonyms: ["contract", "contract type", "employment type", "agency", "pay type"] },
    ],
  },
  cost: {
    id: "cost",
    label: "Overhead / cost",
    plural: "Overheads",
    description: "Money out that isn't wages: rent, energy, software, insurance, suppliers.",
    required: [["category"], ["amount"]],
    fields: [
      { key: "category", label: "Category", type: "text", description: "Rent, energy, software...", synonyms: ["category", "type", "expense", "account", "description", "item"] },
      { key: "amount", label: "Amount", type: "money", description: "Cost per period", synonyms: ["amount", "cost", "value", "total", "price", "monthly cost"] },
      { key: "frequency", label: "Frequency", type: "text", description: "weekly / monthly / quarterly / annual / one-off", synonyms: ["frequency", "period", "billing", "recurring", "every"] },
      { key: "date", label: "Date", type: "date", description: "Invoice or start date", synonyms: ["date", "invoice date", "start date", "paid on"] },
      { key: "supplier", label: "Supplier", type: "text", description: "Who you pay", synonyms: ["supplier", "vendor", "payee", "provider"] },
      { key: "location", label: "Location", type: "text", description: "Site the cost belongs to (blank = shared)", synonyms: ["location", "site", "branch", "store", "venue"] },
    ],
  },
  purchase: {
    id: "purchase",
    label: "Stock purchase / waste",
    plural: "Stock & waste",
    description: "Stock bought from suppliers (invoices, delivery notes) and the waste log.",
    required: [["date"], ["amount"]],
    fields: [
      { key: "date", label: "Date", type: "date", description: "Invoice, delivery or waste date", synonyms: ["date", "invoice date", "delivery date", "delivered"] },
      { key: "amount", label: "Amount (ex VAT)", type: "money", description: "Cost of the stock bought or wasted", synonyms: ["total", "amount", "net", "ex vat", "total ex vat", "line total", "cost", "value"] },
      { key: "supplier", label: "Supplier", type: "text", description: "Who you bought it from", synonyms: ["supplier", "vendor", "from"] },
      { key: "item", label: "Item", type: "text", description: "Product bought or wasted", synonyms: ["item", "product", "description", "ingredient"] },
      { key: "category", label: "Category", type: "text", description: "Meat, dairy, drinks, packaging…", synonyms: ["category", "group", "type of stock"] },
      { key: "quantity", label: "Quantity", type: "number", description: "Units bought (lets us spot supplier price rises)", synonyms: ["qty", "quantity", "units", "cases"] },
      { key: "unit", label: "Unit", type: "text", description: "kg, case, 2L bottle…", synonyms: ["unit", "uom", "pack size", "size"] },
      { key: "kind", label: "Purchase or waste", type: "text", description: "Rows marked waste / wastage / spoilt count as waste", synonyms: ["type", "kind", "entry type", "reason"] },
      { key: "location", label: "Location", type: "text", description: "Site the stock went to", synonyms: ["location", "site", "branch", "store", "venue"] },
    ],
  },
  marketing: {
    id: "marketing",
    label: "Marketing spend",
    plural: "Marketing",
    description: "Campaigns, ads and promotions with their spend.",
    required: [["channel", "campaign"], ["spend"]],
    fields: [
      { key: "channel", label: "Channel", type: "text", description: "Instagram, Google Ads, flyers...", synonyms: ["channel", "platform", "medium", "source"] },
      { key: "campaign", label: "Campaign", type: "text", description: "Campaign name", synonyms: ["campaign", "name", "ad", "promotion"] },
      { key: "spend", label: "Spend", type: "money", description: "Amount spent", synonyms: ["spend", "cost", "amount", "budget", "amount spent"] },
      { key: "startDate", label: "Start date", type: "date", description: "Campaign start", synonyms: ["start", "start date", "from", "date"] },
      { key: "endDate", label: "End date", type: "date", description: "Campaign end", synonyms: ["end", "end date", "to", "until"] },
      { key: "promoCode", label: "Promo code", type: "text", description: "Code customers use, to match sales", synonyms: ["promo code", "code", "voucher", "coupon", "discount code"] },
      { key: "clicks", label: "Clicks", type: "number", description: "Clicks or visits", synonyms: ["clicks", "link clicks", "visits"] },
    ],
  },
  recipe: {
    id: "recipe",
    label: "Recipe / dish cost",
    plural: "Recipes & dish costs",
    description: "What each dish costs to make: a menu costing sheet (dish, selling price, portion cost) or ingredient lines per dish.",
    required: [["item"], ["cost", "ingredientCost"]],
    fields: [
      { key: "item", label: "Dish / menu item", type: "text", description: "The dish or drink on the menu", synonyms: ["dish", "menu item", "item", "recipe", "recipe name", "product", "plu name", "dish name"] },
      { key: "category", label: "Menu section", type: "text", description: "Starters, mains, drinks…", synonyms: ["category", "section", "course", "menu section", "group"] },
      { key: "price", label: "Selling price", type: "money", description: "Menu price (inc VAT unless the column says ex VAT)", synonyms: ["selling price", "menu price", "sell price", "price", "rrp", "price inc vat", "sales price"] },
      { key: "cost", label: "Portion cost", type: "money", description: "Total cost of one portion", synonyms: ["portion cost", "recipe cost", "plate cost", "dish cost", "cost per portion", "food cost", "total cost", "cost"] },
      { key: "ingredient", label: "Ingredient", type: "text", description: "One ingredient line of the recipe", synonyms: ["ingredient", "ingredient name", "component", "stock item"] },
      { key: "ingredientCost", label: "Ingredient line cost", type: "money", description: "Cost of this ingredient in one portion", synonyms: ["line cost", "ingredient cost", "cost of ingredient", "extended cost"] },
      { key: "quantity", label: "Ingredient quantity", type: "number", description: "Amount of the ingredient per portion", synonyms: ["qty", "quantity", "amount", "weight", "grams"] },
      { key: "unit", label: "Unit", type: "text", description: "g, ml, each…", synonyms: ["unit", "uom", "measure"] },
    ],
  },
  stockcount: {
    id: "stockcount",
    label: "Stock take",
    plural: "Stock takes",
    description: "Stock counted on the shelf on a date (item, quantity, value). Two counts + purchases give your true cost of goods.",
    required: [["date"], ["value", "unitCost"]],
    fields: [
      { key: "date", label: "Count date", type: "date", description: "When the stock was counted", synonyms: ["date", "count date", "stock take date", "stocktake date", "period end", "as at"] },
      { key: "item", label: "Item", type: "text", description: "Product counted", synonyms: ["item", "product", "stock item", "ingredient", "description", "sku"] },
      { key: "category", label: "Category", type: "text", description: "Food, drink, dry store…", synonyms: ["category", "group", "type", "area", "store"] },
      { key: "quantity", label: "Quantity on hand", type: "number", description: "Units counted", synonyms: ["qty", "quantity", "counted", "on hand", "closing qty", "count", "units"] },
      { key: "unitCost", label: "Unit cost", type: "money", description: "Cost per unit", synonyms: ["unit cost", "cost per unit", "cost price", "unit price", "price"] },
      { key: "value", label: "Stock value", type: "money", description: "Value of what was counted", synonyms: ["value", "stock value", "closing value", "total value", "valuation", "total cost", "total"] },
      { key: "location", label: "Location", type: "text", description: "Site", synonyms: ["location", "site", "branch", "venue"] },
    ],
  },
  booking: {
    id: "booking",
    label: "Booking / reservation",
    plural: "Bookings",
    description: "Reservations from OpenTable, ResDiary, SevenRooms, Resy…: when, how many guests, and whether they showed.",
    required: [["at"], ["covers"]],
    fields: [
      { key: "at", label: "Booking date & time", type: "datetime", description: "When the guests are booked in for", synonyms: ["visit date", "booking date", "reservation date", "date", "time", "booking time", "reservation time", "arrival", "start"] },
      { key: "covers", label: "Covers", type: "number", description: "Number of guests", synonyms: ["covers", "party size", "guests", "pax", "people", "size", "no of guests"] },
      { key: "status", label: "Status", type: "text", description: "Seated, no-show, cancelled…", synonyms: ["status", "state", "booking status", "outcome", "visit status"] },
      { key: "source", label: "Source", type: "text", description: "Where the booking came from", synonyms: ["source", "channel", "booked via", "origin", "referrer", "partner"] },
      { key: "deposit", label: "Deposit", type: "money", description: "Deposit or card hold taken", synonyms: ["deposit", "prepayment", "deposit amount", "card hold", "no show fee charged"] },
      { key: "fee", label: "Booking fee", type: "money", description: "Fee the booking platform charges you", synonyms: ["fee", "booking fee", "cover fee", "commission", "network fee"] },
      { key: "location", label: "Location", type: "text", description: "Site", synonyms: ["location", "site", "venue", "restaurant"] },
    ],
  },
  payout: {
    id: "payout",
    label: "Payout / statement",
    plural: "Payouts & fees",
    description: "Settlement statements from card processors (Stripe, SumUp, Dojo, Square, Zettle…) and delivery apps (Deliveroo, Uber Eats, Just Eat): gross, fees, net.",
    required: [["date"], ["gross", "net"], ["fees", "commission", "net"]],
    fields: [
      { key: "date", label: "Date", type: "date", description: "Order, settlement or statement date", synonyms: ["date", "payout date", "settlement date", "order date", "statement date", "transfer date", "period end", "created"] },
      { key: "provider", label: "Provider", type: "text", description: "Deliveroo, Uber Eats, Stripe, Dojo…", synonyms: ["provider", "platform", "partner", "processor", "acquirer", "source", "channel"] },
      { key: "gross", label: "Gross / order value", type: "money", description: "Value before fees", synonyms: ["gross", "gross amount", "order value", "subtotal", "sales", "total sales", "amount", "food sales", "basket value"] },
      { key: "commission", label: "Commission", type: "money", description: "Platform commission", synonyms: ["commission", "commission amount", "marketplace fee", "service fee", "platform fee", "uber fee", "deliveroo fee"] },
      { key: "fees", label: "Processing fees", type: "money", description: "Card processing or other fees", synonyms: ["fee", "fees", "processing fee", "processing fees", "transaction fee", "card fee", "charges", "msc"] },
      { key: "adjustments", label: "Adjustments / refunds", type: "money", description: "Refunds, chargebacks, rejected orders, marketing offers deducted", synonyms: ["adjustments", "adjustment", "refunds", "chargebacks", "offers", "marketing", "promotions", "rejections", "other deductions"] },
      { key: "net", label: "Net payout", type: "money", description: "What landed in your bank", synonyms: ["net", "net payout", "payout", "net amount", "amount paid", "settled", "transfer amount", "net total"] },
      { key: "orders", label: "Orders", type: "number", description: "Number of orders or transactions", synonyms: ["orders", "order count", "transactions", "count", "no of orders"] },
      { key: "location", label: "Location", type: "text", description: "Site", synonyms: ["location", "site", "restaurant", "store", "branch"] },
    ],
  },
  payroll: {
    id: "payroll",
    label: "Payroll",
    plural: "Payroll",
    description: "Payroll reports: gross pay plus employer NI, pension and holiday pay per person and pay period.",
    required: [["periodEnd"], ["gross"]],
    fields: [
      { key: "periodEnd", label: "Pay date / period end", type: "date", description: "Pay date or end of the pay period", synonyms: ["pay date", "period end", "payment date", "date", "pay period end", "process date", "tax period"] },
      { key: "periodStart", label: "Period start", type: "date", description: "Start of the pay period", synonyms: ["period start", "from", "start date", "pay period start"] },
      { key: "person", label: "Employee", type: "text", description: "Stored only as an anonymous code", synonyms: ["employee", "name", "staff", "employee name", "worker", "payee", "employee id"] },
      { key: "role", label: "Role", type: "text", description: "Job title or department", synonyms: ["role", "job title", "department", "position"] },
      { key: "gross", label: "Gross pay", type: "money", description: "Gross pay (wages, overtime, tronc excluded if separate)", synonyms: ["gross", "gross pay", "total gross", "gross wages", "total pay", "gross earnings"] },
      { key: "employerNi", label: "Employer NI", type: "money", description: "Employer's National Insurance", synonyms: ["employer ni", "ers ni", "er ni", "employer nic", "employers ni", "secondary ni"] },
      { key: "pension", label: "Employer pension", type: "money", description: "Employer pension contribution", synonyms: ["employer pension", "er pension", "ers pension", "pension employer", "pension"] },
      { key: "holidayPay", label: "Holiday pay", type: "money", description: "Holiday pay in this period", synonyms: ["holiday pay", "holiday", "hol pay", "annual leave pay"] },
      { key: "hours", label: "Hours", type: "duration", description: "Hours paid", synonyms: ["hours", "hours paid", "total hours", "basic hours"] },
      { key: "location", label: "Location", type: "text", description: "Site", synonyms: ["location", "site", "branch", "cost centre", "cost center"] },
    ],
  },
  cashup: {
    id: "cashup",
    label: "Cash-up",
    plural: "Cash-ups",
    description: "End-of-day till reconciliation: cash expected vs counted, card totals, petty cash.",
    required: [["date"], ["variance", "counted"]],
    fields: [
      { key: "date", label: "Date", type: "date", description: "Trading day", synonyms: ["date", "trading date", "business date", "day", "session date"] },
      { key: "expected", label: "Cash expected", type: "money", description: "Cash the till says you should have", synonyms: ["expected", "cash expected", "expected cash", "system cash", "till cash", "cash sales", "theoretical"] },
      { key: "counted", label: "Cash counted", type: "money", description: "Cash actually counted", synonyms: ["counted", "cash counted", "actual cash", "declared", "cash declared", "banked", "actual"] },
      { key: "variance", label: "Over / short", type: "money", description: "Counted minus expected", synonyms: ["variance", "over short", "over/short", "difference", "discrepancy", "shortfall", "over under"] },
      { key: "card", label: "Card total", type: "money", description: "Card takings for the day", synonyms: ["card", "card total", "cards", "pdq", "card takings"] },
      { key: "pettyCash", label: "Petty cash out", type: "money", description: "Paid out of the till", synonyms: ["petty cash", "paid out", "payouts", "paid outs", "cash paid out"] },
      { key: "location", label: "Location", type: "text", description: "Site", synonyms: ["location", "site", "branch", "venue"] },
    ],
  },
  ledger: {
    id: "ledger",
    label: "Bank / accounts transactions",
    plural: "Bank & accounts",
    description: "Bank statements or Xero/QuickBooks/Sage transactions: every payment in and out, which we sort into cost lines.",
    required: [["date"], ["amount", "paidOut", "paidIn"], ["description", "contact", "account"]],
    fields: [
      { key: "date", label: "Date", type: "date", description: "Transaction date", synonyms: ["date", "transaction date", "posted date", "value date", "posting date"] },
      { key: "description", label: "Description", type: "text", description: "What the payment was", synonyms: ["description", "details", "narrative", "memo", "reference", "particulars", "transaction description", "payee", "name"] },
      { key: "contact", label: "Contact / payee", type: "text", description: "Supplier or customer", synonyms: ["contact", "payee", "supplier", "vendor", "counterparty", "merchant", "name"] },
      { key: "account", label: "Account / category", type: "text", description: "Nominal account or category", synonyms: ["account", "account name", "category", "nominal", "nominal code", "gl account", "account code", "type"] },
      { key: "amount", label: "Amount (− = paid out)", type: "money", description: "Signed amount: negative is money out", synonyms: ["amount", "value", "net", "gross", "total", "transaction amount"] },
      { key: "paidOut", label: "Paid out / debit", type: "money", description: "Money out", synonyms: ["paid out", "money out", "debit", "spent", "withdrawals", "out", "dr"] },
      { key: "paidIn", label: "Paid in / credit", type: "money", description: "Money in", synonyms: ["paid in", "money in", "credit", "received", "deposits", "in", "cr"] },
      { key: "location", label: "Location", type: "text", description: "Site or tracking category", synonyms: ["location", "site", "tracking", "class", "department", "cost centre"] },
    ],
  },
  review: {
    id: "review",
    label: "Review",
    plural: "Reviews",
    description: "Customer reviews from Google, TripAdvisor, OpenTable, delivery apps: date and star rating.",
    required: [["date"], ["rating"]],
    fields: [
      { key: "date", label: "Date", type: "date", description: "Review date", synonyms: ["date", "review date", "published", "created", "posted"] },
      { key: "rating", label: "Rating", type: "number", description: "Star rating (out of 5 or 10)", synonyms: ["rating", "stars", "score", "overall", "overall rating", "star rating"] },
      { key: "platform", label: "Platform", type: "text", description: "Google, TripAdvisor…", synonyms: ["platform", "source", "site", "channel", "provider"] },
      { key: "text", label: "Review text", type: "text", description: "What they wrote (used for keywords such as ‘slow’ or ‘cold’)", synonyms: ["review", "text", "comment", "comments", "review text", "feedback", "body"] },
    ],
  },
};

export const ENTITY_IDS = Object.keys(ENTITIES) as EntityId[];

/* ---------- canonical records (what the executor produces) ---------- */

/** Local wall-clock time as "YYYY-MM-DDTHH:mm" (UK businesses: no timezone maths needed). */
export type LocalDateTime = string;
/** "YYYY-MM-DD" */
export type LocalDate = string;

export interface SaleRecord {
  occurredAt: LocalDateTime;
  gross: number | null;
  net: number;
  vat: number | null;
  discount: number;
  refund: number;
  item: string | null;
  category: string | null;
  quantity: number | null;
  /** Orders in this row when the export is a summary; null for line-level exports. */
  orders: number | null;
  cost: number | null;
  location: string | null;
  channel: string | null;
  promoCode: string | null;
  receiptId: string | null;
  /* Added later: optional so records imported before still read. */
  covers?: number | null;
  tip?: number | null;
  serviceCharge?: number | null;
  paymentMethod?: string | null;
  table?: string | null;
  server?: string | null; // anonymised code
  void?: number | null;
  comp?: number | null;
}

export interface ShiftRecord {
  start: LocalDateTime;
  end: LocalDateTime;
  hours: number;
  cost: number;
  rate: number | null;
  role: string | null;
  person: string | null; // anonymised code
  location: string | null;
  breakMinutes?: number | null;
  contract?: string | null;
  /** True for a planned rota, false/absent for worked hours (timesheets). */
  planned?: boolean;
}

export type Frequency = "weekly" | "monthly" | "quarterly" | "annual" | "one-off";

export interface CostRecord {
  category: string;
  amount: number;
  frequency: Frequency;
  monthly: number;
  date: LocalDate | null;
  supplier: string | null;
  location: string | null;
  /** Set for costs written as a share of sales ("1.75%"); `monthly` is then 0 and the cost follows sales. */
  pctOfSales?: number;
}

export interface MarketingRecord {
  channel: string;
  campaign: string;
  spend: number;
  startDate: LocalDate | null;
  endDate: LocalDate | null;
  promoCode: string | null;
  clicks: number | null;
}

export interface PurchaseRecord {
  date: LocalDate;
  amount: number;
  supplier: string | null;
  item: string | null;
  category: string | null;
  quantity: number | null;
  unit: string | null;
  kind: "purchase" | "waste";
  location: string | null;
}

export interface RecipeRecord {
  item: string;
  category: string | null;
  /** Menu price ex VAT. */
  price: number | null;
  /** Cost of the whole portion when the row is a dish, or of this ingredient when `ingredient` is set. */
  cost: number;
  ingredient: string | null;
  quantity: number | null;
  unit: string | null;
}

export interface StockCountRecord {
  date: LocalDate;
  item: string | null;
  category: string | null;
  quantity: number | null;
  unitCost: number | null;
  value: number;
  location: string | null;
}

export type BookingStatus = "seated" | "no-show" | "cancelled" | "walk-in" | "booked";

export interface BookingRecord {
  at: LocalDateTime;
  covers: number;
  status: BookingStatus;
  source: string | null;
  deposit: number | null;
  fee: number | null;
  location: string | null;
}

export type PayoutKind = "delivery" | "card" | "booking" | "other";

export interface PayoutRecord {
  date: LocalDate;
  provider: string | null;
  kind: PayoutKind;
  gross: number | null;
  /** Everything the provider kept: commission + processing fees. */
  fees: number;
  adjustments: number;
  net: number | null;
  orders: number | null;
  location: string | null;
}

export interface PayrollRecord {
  periodStart: LocalDate | null;
  periodEnd: LocalDate;
  person: string | null; // anonymised code
  role: string | null;
  gross: number;
  employerNi: number | null;
  pension: number | null;
  holidayPay: number | null;
  hours: number | null;
  location: string | null;
}

export interface CashupRecord {
  date: LocalDate;
  expected: number | null;
  counted: number | null;
  /** Counted − expected: negative means cash is missing. */
  variance: number;
  card: number | null;
  pettyCash: number | null;
  location: string | null;
}

export interface LedgerRecord {
  date: LocalDate;
  description: string;
  contact: string | null;
  account: string | null;
  /** Positive = money out, negative = money in. */
  amount: number;
  location: string | null;
}

export interface ReviewRecord {
  date: LocalDate;
  /** Normalised to 0–5. */
  rating: number;
  platform: string | null;
  text: string | null;
}

export type AnyRecord =
  | SaleRecord
  | ShiftRecord
  | CostRecord
  | MarketingRecord
  | PurchaseRecord
  | RecipeRecord
  | StockCountRecord
  | BookingRecord
  | PayoutRecord
  | PayrollRecord
  | CashupRecord
  | LedgerRecord
  | ReviewRecord;

export interface RecordsByEntity {
  sale: SaleRecord[];
  shift: ShiftRecord[];
  cost: CostRecord[];
  marketing: MarketingRecord[];
  purchase: PurchaseRecord[];
  recipe: RecipeRecord[];
  stockcount: StockCountRecord[];
  booking: BookingRecord[];
  payout: PayoutRecord[];
  payroll: PayrollRecord[];
  cashup: CashupRecord[];
  ledger: LedgerRecord[];
  review: ReviewRecord[];
}

export const emptyRecords = (): RecordsByEntity => ({
  sale: [],
  shift: [],
  cost: [],
  marketing: [],
  purchase: [],
  recipe: [],
  stockcount: [],
  booking: [],
  payout: [],
  payroll: [],
  cashup: [],
  ledger: [],
  review: [],
});
