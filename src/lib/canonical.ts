/**
 * The canonical data model: every source is translated into these four
 * entities, and all analytics read only from them.
 */

export type EntityId = "sale" | "shift" | "cost" | "marketing" | "purchase";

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
      { key: "orders", label: "Orders / covers", type: "number", description: "Number of orders when each row is a summary (e.g. sales by hour)", synonyms: ["orders", "no of orders", "order count", "covers", "transactions", "checks", "bills"] },
      { key: "quantity", label: "Quantity", type: "number", description: "Units sold", synonyms: ["qty", "quantity", "units", "count"] },
      { key: "cost", label: "Cost of goods", type: "money", description: "Cost of the goods sold for this line (total, not per unit)", synonyms: ["cost", "cogs", "cost of goods", "unit cost"] },
      { key: "location", label: "Location", type: "text", description: "Site, shop or branch", synonyms: ["location", "site", "branch", "store", "venue", "shop"] },
      { key: "channel", label: "Channel", type: "text", description: "Eat in, takeaway, Deliveroo, Uber Eats, Just Eat...", synonyms: ["channel", "source", "order type", "dining option", "platform", "fulfilment", "table type", "type"] },
      { key: "promoCode", label: "Promo code", type: "text", description: "Discount or promo code used (links sales to marketing)", synonyms: ["promo", "promo code", "voucher", "coupon", "discount name", "discount code", "code"] },
      { key: "receiptId", label: "Receipt / transaction ID", type: "text", description: "Unique transaction reference", synonyms: ["transaction id", "receipt", "receipt no", "order id", "bill", "bill no", "check no", "ticket", "ref", "reference", "id", "invoice"] },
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

export type AnyRecord = SaleRecord | ShiftRecord | CostRecord | MarketingRecord | PurchaseRecord;

export interface RecordsByEntity {
  sale: SaleRecord[];
  shift: ShiftRecord[];
  cost: CostRecord[];
  marketing: MarketingRecord[];
  purchase: PurchaseRecord[];
}
