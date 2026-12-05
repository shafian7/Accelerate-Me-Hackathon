// The extra exports that give each demo the full picture: delivery & card statements, bookings,
// cash-ups, bank statement, reviews, stock takes and recipe costings. Built from the demos' own
// sales so the numbers agree with each other. Seeded and repeatable.
// Usage: node scripts/make-foundry-samples.mjs
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

let seed = 9071;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const add = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
const dow = (d) => (new Date(ms(d)).getUTCDay() + 6) % 7;
const uk = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const iso = (ukd) => `${ukd.slice(6, 10)}-${ukd.slice(3, 5)}-${ukd.slice(0, 2)}`;
const m2 = (n) => n.toFixed(2);
const OUT = join(process.cwd(), "public", "samples");
const csv = (rows) => rows.map((r) => r.map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\r\n") + "\r\n";
const write = (f, rows) => {
  writeFileSync(join(OUT, f), csv(rows));
  console.log(f, rows.length - 1, "rows");
};

/* ------------------------------------------------------------------ curry house */
const FROM = "2026-10-10";
const TO = "2026-12-04";
const sales = readFileSync(join(OUT, "curry-house-sales-by-hour.csv"), "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(","))
  .map(([d, hour, type, orders, gross]) => ({ date: iso(d), hour, type, orders: +orders, gross: +gross }))
  .filter((r) => r.date >= FROM && r.date <= TO);

// Deliveroo: one line per order, 35% all-in (commission + marketing offers), a few refunds.
{
  const rows = [["Restaurant", "Order ID", "Order date", "Order value", "Commission", "Adjustments", "Net payout"]];
  let id = 900000;
  for (const r of sales.filter((x) => x.type === "Deliveroo")) {
    for (let i = 0; i < r.orders; i++) {
      const value = r.gross / r.orders;
      const commission = value * 0.35;
      const adj = rnd() < 0.03 ? -Math.min(value, 6 + rnd() * 10) : 0;
      rows.push(["Rusholme Curry House", `GB-${id++}`, uk(r.date), m2(value), m2(commission), m2(adj), m2(value - commission + adj)]);
    }
  }
  write("curry-house-deliveroo-statement.csv", rows);
}

// Card settlements (Dojo): 85% of in-house takings go on card, 1.75% blended rate.
const byDay = new Map();
for (const r of sales) {
  const x = byDay.get(r.date) ?? { inHouse: 0, dineOrders: 0, all: 0 };
  if (r.type === "Dine In" || r.type === "Collection") x.inHouse += r.gross;
  if (r.type === "Dine In") x.dineOrders += r.orders;
  x.all += r.gross;
  byDay.set(r.date, x);
}
const days = [...byDay.keys()].sort();
{
  const rows = [["Settlement Date", "Provider", "Transactions", "Gross Amount", "Processing Fees", "Net Settlement"]];
  for (const d of days) {
    const card = byDay.get(d).inHouse * 0.85;
    if (card <= 0) continue;
    const fees = card * 0.0175;
    rows.push([uk(add(d, 1)), "Dojo Card Payments", Math.round(card / 32), m2(card), m2(fees), m2(card - fees)]);
  }
  write("curry-house-card-settlements.csv", rows);
}

// Bookings (OpenTable): about half the dine-in tables are booked; 7% no-shows on weekends.
{
  const rows = [["Visit Date", "Visit Time", "Party Size", "Status", "Source", "Booking Fee"]];
  for (const d of days) {
    const tables = Math.round(byDay.get(d).dineOrders * 0.5);
    const weekend = dow(d) >= 4;
    for (let i = 0; i < tables; i++) {
      const size = pick([2, 2, 2, 3, 4, 4, 4, 5, 6, 8]);
      const u = rnd();
      const status = u < (weekend ? 0.07 : 0.03) ? "No Show" : u < (weekend ? 0.12 : 0.07) ? "Cancelled" : "Seated";
      const network = rnd() < 0.25;
      const time = `${pick(["17", "18", "18", "19", "19", "19", "20", "20", "21"])}:${pick(["00", "15", "30", "45"])}`;
      rows.push([uk(d), time, size, status, network ? "OpenTable Network" : "Restaurant Website", network && status === "Seated" ? m2(size * 1.5) : "0.00"]);
    }
  }
  write("curry-house-bookings.csv", rows);
}

// Cash-ups: 12% of in-house takings in cash; a few short tills, mostly Fri/Sat.
{
  const rows = [["Trading Date", "Cash Expected", "Cash Counted", "Card Total", "Paid Outs"]];
  for (const d of days) {
    const expected = byDay.get(d).inHouse * 0.12;
    const short = rnd() < (dow(d) >= 4 ? 0.25 : 0.08) ? 5 + Math.round(rnd() * 35) : 0;
    rows.push([uk(d), m2(expected), m2(expected - short), m2(byDay.get(d).inHouse * 0.85), rnd() < 0.15 ? m2(5 + rnd() * 20) : "0.00"]);
  }
  write("curry-house-cash-up.csv", rows);
}

// Bank statement (Lloyds layout): every bill, including the ones not on the overheads sheet.
{
  const rows = [["Transaction Date", "Transaction Type", "Transaction Description", "Debit Amount", "Credit Amount", "Balance"]];
  let bal = 18450.2;
  const tx = [];
  for (const month of ["2026-10", "2026-11"]) {
    const on = (day, type, desc, out, inn = 0) => tx.push({ d: `${month}-${String(day).padStart(2, "0")}`, type, desc, out, inn });
    on(1, "DD", "WILMSLOW RD PROPERTIES RENT", 4250);
    on(1, "DD", "MANCHESTER CITY COUNCIL NNDR", 712);
    on(3, "DD", "BRITISH GAS BUSINESS", 1185 + Math.round(rnd() * 160));
    on(4, "DD", "OCTOPUS ENERGY ELEC", 1460 + Math.round(rnd() * 180));
    on(5, "DD", "UNITED UTILITIES WATER", 236);
    on(6, "DD", "BIFFA WASTE SERVICES", 318);
    on(7, "DD", "BT BUSINESS BROADBAND", 64);
    on(8, "DD", "PPL PRS LTD MUSIC LICENCE", 58);
    on(9, "DD", "RENTOKIL INITIAL PEST", 89);
    on(10, "DD", "HISCOX INSURANCE", 196);
    on(12, "DD", "FUNDING CIRCLE LOAN", 1120);
    on(14, "DD", "EPOS NOW SUBSCRIPTION", 79);
    on(15, "DD", "SKY BUSINESS TV", 142);
    on(18, "FPO", "LINEN EXPRESS LAUNDRY", 168 + Math.round(rnd() * 40));
    on(20, "FPO", "ACCOUNTANCY SERVICES LTD", 240);
    on(22, "DEB", "MAKRO MANCHESTER", 310 + Math.round(rnd() * 90));
    on(24, "FPO", "A KHAN", 400);
    on(26, "DD", "LLOYDS BANK CHARGES", 38.5);
    on(27, "DD", "NEST PENSIONS", 0); // payroll pension goes with payroll, shown for realism only when > 0
    for (const wk of [2, 9, 16, 23, 30]) on(Math.min(28, wk), "BGC", "DELIVEROO PAYOUT", 0, 2900 + Math.round(rnd() * 900));
  }
  tx.sort((a, b) => a.d.localeCompare(b.d));
  for (const t of tx) {
    if (!t.out && !t.inn) continue;
    bal += t.inn - t.out;
    rows.push([uk(t.d), t.type, t.desc, t.out ? m2(t.out) : "", t.inn ? m2(t.inn) : "", m2(bal)]);
  }
  write("curry-house-bank-statement.csv", rows);
}

// Reviews: mostly happy, slow-service complaints on busy nights.
{
  const good = ["Best lamb bhuna in Rusholme, generous portions.", "Lovely staff and the naan was perfect.", "Great value, quick service on a weeknight.", "Proper curry house, will be back.", "Biryani was spot on, friendly team."];
  const bad = ["Waited nearly an hour for mains on a Saturday.", "Food lovely but naan arrived cold.", "Booked table wasn't ready, 25 minute wait.", "Delivery took 70 minutes and was lukewarm."];
  const rows = [["Date", "Rating", "Platform", "Review"]];
  for (const d of days) {
    const n = dow(d) >= 4 ? 2 : rnd() < 0.5 ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const sad = rnd() < (dow(d) >= 4 ? 0.25 : 0.1);
      rows.push([uk(d), sad ? pick([2, 2, 3]) : pick([4, 5, 5, 5]), pick(["Google", "Google", "TripAdvisor"]), sad ? pick(bad) : pick(good)]);
    }
  }
  write("curry-house-reviews.csv", rows);
}

// Stock takes at the end of October and November.
{
  const items = [
    ["Lamb shoulder", "Meat", "kg", 12.4, 14],
    ["Chicken thigh", "Meat", "kg", 6.2, 22],
    ["Basmati rice", "Dry", "kg", 2.1, 40],
    ["Chapati flour", "Dry", "kg", 0.95, 32],
    ["Onions", "Produce", "kg", 0.85, 25],
    ["Tomatoes (tinned)", "Dry", "tin", 1.1, 48],
    ["Ghee", "Dairy", "kg", 9.8, 6],
    ["Yoghurt", "Dairy", "kg", 2.4, 10],
    ["Spice mix (house)", "Dry", "kg", 11.5, 7],
    ["Cobra 330ml", "Drinks", "bottle", 0.98, 140],
    ["Soft drinks", "Drinks", "can", 0.42, 160],
    ["House wine", "Drinks", "bottle", 5.6, 30],
    ["Takeaway containers", "Packaging", "pack", 7.5, 12],
    ["Cooking oil", "Dry", "litre", 1.6, 30],
  ];
  const rows = [["Rusholme Curry House - Stock Take"], ["Counted by: Head chef"], [], ["Item", "Category", "Count Date", "On Hand", "Unit", "Unit Cost", "Total Value"]];
  let total = 0;
  for (const date of ["2026-10-31", "2026-11-30"]) {
    for (const [item, cat, unit, cost, qty] of items) {
      const q = Math.max(1, Math.round(qty * (0.8 + rnd() * 0.5)));
      total += q * cost;
      rows.push([item, cat, uk(date), q, unit, m2(cost), m2(q * cost)]);
    }
  }
  rows.push(["TOTAL", "", "", "", "", "", m2(total)]);
  writeFileSync(join(OUT, "curry-house-stock-take.csv"), csv(rows));
  console.log("curry-house-stock-take.csv", rows.length - 5, "rows");
}

/* ------------------------------------------------------------------ café recipes */
write("cafe-recipe-costings.csv", [
  ["Item", "Category", "Sell Price", "Cost per Portion"],
  ["Cappuccino", "Coffee", "3.70", "0.62"],
  ["Latte", "Coffee", "3.80", "0.68"],
  ["Flat White", "Coffee", "3.60", "0.60"],
  ["Americano", "Coffee", "3.20", "0.38"],
  ["Iced Latte", "Cold Drinks", "4.20", "0.82"],
  ["Fresh OJ", "Cold Drinks", "3.50", "1.35"],
  ["Breakfast Tea", "Hot Drinks", "2.80", "0.22"],
  ["Hot Chocolate", "Hot Drinks", "3.90", "0.74"],
  ["Croissant", "Pastries", "2.90", "1.05"],
  ["Pain au Chocolat", "Pastries", "3.20", "1.12"],
  ["Banana Bread", "Cakes", "3.50", "0.70"],
  ["Avocado Sourdough", "Food", "9.50", "3.65"],
  ["Toastie", "Food", "6.95", "1.90"],
  ["Halloumi Wrap", "Food", "8.25", "3.30"],
  ["Breakfast Bap", "Food", "7.50", "2.05"],
  ["Soup & Bread", "Food", "6.50", "1.25"],
]);

/* ------------------------------------------------------------------ trattoria recipes (ingredient lines) */
{
  const dishes = [
    ["Burrata", "Starter", "9.50", [["Burrata 125g", 1, "each", 2.2], ["Heritage tomatoes", 80, "g", 0.48], ["Sourdough", 1, "slice", 0.2], ["Olive oil", 10, "ml", 0.12]]],
    ["Calamari", "Starter", "8.75", [["Squid", 150, "g", 1.65], ["Flour & semolina", 40, "g", 0.06], ["Aioli", 30, "g", 0.18], ["Lemon", 0.25, "each", 0.08]]],
    ["Margherita", "Main", "12.50", [["Pizza dough", 250, "g", 0.38], ["San Marzano tomato", 90, "g", 0.32], ["Fior di latte", 110, "g", 1.05], ["Basil", 3, "g", 0.09]]],
    ["Rigatoni Ragu", "Main", "16.50", [["Rigatoni", 120, "g", 0.3], ["Beef & pork ragu", 220, "g", 2.95], ["Parmesan", 15, "g", 0.36]]],
    ["Seabass", "Main", "21.00", [["Seabass fillets", 2, "each", 6.4], ["New potatoes", 180, "g", 0.32], ["Salsa verde", 30, "g", 0.42], ["Tenderstem", 80, "g", 0.78]]],
    ["Tiramisu", "Dessert", "7.50", [["Mascarpone", 80, "g", 0.62], ["Savoiardi", 4, "each", 0.32], ["Espresso & marsala", 30, "ml", 0.22]]],
    ["Negroni", "Drinks", "10.50", [["Gin", 25, "ml", 0.78], ["Campari", 25, "ml", 0.62], ["Vermouth", 25, "ml", 0.4], ["Orange", 0.1, "each", 0.05]]],
    ["House Red 175ml", "Drinks", "7.20", [["House red", 175, "ml", 1.95]]],
    ["Peroni", "Drinks", "5.80", [["Peroni 330ml", 1, "bottle", 1.18]]],
  ];
  const rows = [["Dish", "Section", "Menu Price", "Ingredient", "Qty", "Unit", "Line Cost"]];
  for (const [dish, section, price, lines] of dishes) for (const [ing, q, unit, cost] of lines) rows.push([dish, section, price, ing, q, unit, m2(cost)]);
  write("trattoria-recipe-costings.csv", rows);
}
