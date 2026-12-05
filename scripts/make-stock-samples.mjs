// Supplier purchases + waste logs for both demos, and the curry house overheads.
// Seeded and repeatable. Usage: node scripts/make-stock-samples.mjs
import { writeFileSync } from "fs";
import { join } from "path";

let seed = 4242;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const add = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
const dow = (d) => (new Date(ms(d)).getUTCDay() + 6) % 7;
const uk = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const vary = (q, pct = 0.15) => Math.max(1, Math.round(q * (1 + (rnd() * 2 - 1) * pct)));
const OUT = join(process.cwd(), "public", "samples");
const csv = (rows) => rows.map((r) => r.map((v) => (/[",]/.test(String(v)) ? `"${v}"` : v)).join(",")).join("\r\n") + "\r\n";
const HEAD = ["Date", "Supplier", "Item", "Category", "Qty", "Unit", "Total (ex VAT)", "Type"];

/**
 * lines: [supplier, item, category, unit, qty, price, days(dow list), priceAfter?, changeFrom?]
 * waste: [item, category, unit, avgQty, unitCost, probability]
 */
function build(from, to, lines, waste) {
  const rows = [HEAD];
  for (let d = from; d <= to; d = add(d, 1)) {
    for (const [supplier, item, cat, unit, qty, price, days, after, changeFrom] of lines) {
      if (!days.includes(dow(d))) continue;
      const q = vary(qty);
      const p = after && d >= changeFrom ? after : price;
      rows.push([uk(d), supplier, item, cat, q, unit, (q * p).toFixed(2), "Purchase"]);
    }
    for (const [item, cat, unit, avg, cost, prob] of waste) {
      if (rnd() > prob) continue;
      const q = vary(avg, 0.5);
      rows.push([uk(d), "", item, cat, q, unit, (q * cost).toFixed(2), "Waste"]);
    }
  }
  return rows;
}

const ALL = [0, 1, 2, 3, 4, 5, 6];
// ---------- café (19 Oct – 29 Nov 2026) ----------
const cafe = build("2026-10-19", "2026-11-29", [
  ["Cotton's Dairy", "Whole milk", "Dairy", "2L", 70, 1.85, [0, 2, 4], 2.1, "2026-11-09"],
  ["Cotton's Dairy", "Oat milk", "Dairy", "1L", 48, 1.6, [0, 3]],
  ["Ancoats Coffee Roasters", "Espresso blend", "Coffee", "1kg", 30, 22.0, [1]],
  ["Pollen Bakery", "Croissant", "Bakery", "each", 95, 0.85, ALL],
  ["Pollen Bakery", "Pain au chocolat", "Bakery", "each", 45, 0.95, ALL],
  ["Pollen Bakery", "Sourdough loaf", "Bakery", "each", 26, 2.6, [0, 2, 4, 5]],
  ["Booker", "Avocados", "Produce", "case of 20", 7, 16.5, [0, 3]],
  ["Booker", "Halloumi", "Chilled", "1kg", 18, 9.8, [0, 3], 10.6, "2026-11-12"],
  ["Booker", "Free-range eggs", "Chilled", "tray of 30", 9, 7.2, [0, 3]],
  ["Booker", "Oranges for juicing", "Produce", "15kg box", 6, 14.0, [0, 3]],
  ["Booker", "Soup ingredients", "Produce", "batch", 4, 18.0, [0, 2, 4]],
  ["Booker", "Bacon & sausages", "Chilled", "case", 4, 32.0, [0, 3]],
  ["Booker", "Cleaning & sundries", "Sundries", "order", 1, 95.0, [0]],
  ["Booker", "Cake ingredients", "Dry goods", "order", 1, 140.0, [0, 3]],
  ["Vegware", "Takeaway cups & lids", "Packaging", "case of 1000", 1, 168.0, [2]],
  ["Booker", "Soft drinks & juices", "Drinks", "case", 12, 13.5, [1, 4]],
], [
  ["Croissant", "Bakery", "each", 11, 0.85, 1],
  ["Pain au chocolat", "Bakery", "each", 6, 0.95, 0.9],
  ["Banana bread", "Cakes", "slice", 5, 0.9, 0.8],
  ["Whole milk", "Dairy", "2L", 3, 1.95, 0.4],
  ["Avocados", "Produce", "each", 6, 0.83, 0.5],
  ["Soup", "Food", "portion", 6, 1.2, 0.7],
]);
writeFileSync(join(OUT, "cafe-purchases.csv"), csv(cafe));

// ---------- curry house (last 8 weeks: 10 Oct – 4 Dec 2026) ----------
const curry = build("2026-10-10", "2026-12-04", [
  ["Rusholme Halal Butchers", "Chicken thigh", "Meat", "kg", 160, 5.2, [1, 4], 5.9, "2026-11-10"],
  ["Rusholme Halal Butchers", "Lamb leg", "Meat", "kg", 55, 11.5, [1, 4]],
  ["Bestway", "Basmati rice", "Dry goods", "20kg sack", 6, 28.0, [0]],
  ["Bestway", "Spices (assorted)", "Dry goods", "order", 1, 180.0, [0]],
  ["Bestway", "Ghee & oil", "Dry goods", "order", 1, 150.0, [0]],
  ["Smithfield Veg", "Onions, tomatoes & herbs", "Produce", "order", 1, 210.0, [0, 3, 5]],
  ["Patel Dairy", "Yoghurt, cream & paneer", "Dairy", "order", 1, 225.0, [1, 4]],
  ["Bestway", "Soft drinks & lassi", "Drinks", "order", 1, 400.0, [2]],
  ["Packaging Direct", "Foil containers & bags", "Packaging", "case", 7, 50.0, [2], 56.0, "2026-11-01"],
], [
  ["Cooked rice", "Food", "portion", 18, 0.45, 1],
  ["Curry (end of night)", "Food", "portion", 9, 2.1, 0.9],
  ["Naan dough", "Food", "portion", 14, 0.25, 0.8],
  ["Coriander & salad", "Produce", "bunch", 6, 0.6, 0.6],
]);
writeFileSync(join(OUT, "curry-house-purchases.csv"), csv(curry));

writeFileSync(join(OUT, "curry-house-overheads.csv"), csv([
  ["Expense", "Supplier", "Amount", "Billing", "Date paid"],
  ["Rent", "Wilmslow Rd Properties", "£4,200.00", "Monthly", "01/12/2026"],
  ["Business rates", "Manchester City Council", "£9,800.00", "Annual", "01/04/2026"],
  ["Energy (gas & electric)", "EDF Business", "£2,150.00", "Monthly", "15/11/2026"],
  ["Insurance", "Hiscox", "£2,400.00", "Annual", "10/02/2026"],
  ["Software - EPOS", "Epos Now", "£89.00", "Monthly", "03/11/2026"],
  ["Accountant", "Rahman & Co", "£1,200.00", "Quarterly", "30/09/2026"],
  ["Waste collection", "Biffa", "£65.00", "Weekly", "27/11/2026"],
  ["Music licence", "PPL PRS", "£540.00", "Annual", "20/01/2026"],
]));

console.log(`cafe purchases ${cafe.length - 1}, curry purchases ${curry.length - 1}`);
