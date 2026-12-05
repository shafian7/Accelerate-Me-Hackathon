// Generates realistic, deliberately imperfect sample exports for a two-site Manchester café.
// Seeded, so the output is the same every run.  Usage: node scripts/make-samples.mjs
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

let seed = 20261205;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const poisson = (l) => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
const pad = (n) => String(n).padStart(2, "0");
const gbp = (n) => (n < 0 ? "-£" : "£") + Math.abs(n).toFixed(2);
const csv = (rows) => rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\r\n") + "\r\n";

const OUT = join(process.cwd(), "public", "samples");
mkdirSync(OUT, { recursive: true });

const START = new Date(Date.UTC(2026, 9, 19)); // Mon 19 Oct 2026
const WEEKS = 6;
const days = Array.from({ length: WEEKS * 7 }, (_, i) => new Date(START.getTime() + i * 86400000));
const dmy = (d) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const iso = (d) => d.toISOString().slice(0, 10);
const dow = (d) => (d.getUTCDay() + 6) % 7; // Mon = 0

/* ---------- menu ---------- */
const MENU = [
  ["Coffee", "Flat White", 3.6, 0.7], ["Coffee", "Latte", 3.8, 0.75], ["Coffee", "Americano", 3.2, 0.45], ["Coffee", "Cappuccino", 3.7, 0.72],
  ["Hot Drinks", "Breakfast Tea", 2.8, 0.25], ["Hot Drinks", "Hot Chocolate", 3.9, 0.9], ["Cold Drinks", "Iced Latte", 4.2, 0.85], ["Cold Drinks", "Fresh OJ", 3.5, 1.4],
  ["Pastries", "Croissant", 2.9, 0.95], ["Pastries", "Pain au Chocolat", 3.2, 1.05], ["Cakes", "Banana Bread", 3.5, 0.9],
  ["Food", "Breakfast Bap", 7.5, 2.4], ["Food", "Avocado Sourdough", 9.5, 3.9], ["Food", "Soup & Bread", 6.5, 1.8], ["Food", "Halloumi Wrap", 8.25, 3.5], ["Food", "Toastie", 6.95, 2.1],
];
const drinks = MENU.filter((m) => /Coffee|Drinks/.test(m[0]));
const food = MENU.filter((m) => !/Coffee|Drinks/.test(m[0]));

/* transactions per hour (Mon..Sun profile) for the main site; Ancoats trades at 60% */
const HOURLY = { 7: 16, 8: 30, 9: 26, 10: 19, 11: 17, 12: 29, 13: 26, 14: 13, 15: 7, 16: 5, 17: 3 };
const DAY_MULT = [0.85, 0.8, 0.82, 0.9, 1.05, 1.35, 1.1];
const SITES = [{ name: "Northern Quarter", mult: 1, close: 18 }, { name: "Ancoats", mult: 0.6, close: 17 }];

/* ---------- 1. Square-style item sales ---------- */
const salesRows = [["Date", "Time", "Time Zone", "Category", "Item", "Qty", "Price Point Name", "SKU", "Modifiers Applied", "Gross Sales", "Discounts", "Discount Name", "Net Sales", "Tax", "Transaction ID", "Payment ID", "Device Name", "Location", "Dining Option", "Channel"]];
let txn = 0;
const CAMPAIGNS = [
  { code: "INSTA10", pct: 0.1, from: "2026-10-26", to: "2026-11-15", rate: 0.07 },
  { code: "FLYER5", pct: 0.15, from: "2026-11-02", to: "2026-11-22", rate: 0.006 },
  { code: "UNI20", pct: 0.2, from: "2026-10-19", to: "2026-11-08", rate: 0.04 },
];
for (const d of days) {
  const date = iso(d);
  for (const site of SITES) {
    for (const [h, base] of Object.entries(HOURLY)) {
      const hour = Number(h);
      if (hour >= site.close) continue;
      const weekendShift = dow(d) >= 5 && hour >= 9 && hour <= 13 ? 1.25 : 1;
      const n = poisson(base * site.mult * DAY_MULT[dow(d)] * weekendShift);
      for (let t = 0; t < n; t++) {
        txn++;
        const id = `T${(900000 + txn).toString(36).toUpperCase()}`;
        const min = Math.floor(rnd() * 60), sec = Math.floor(rnd() * 60);
        // Delivery apps only at Ancoats, lunchtime/afternoon
        let dining = rnd() < 0.55 ? "For Here" : "To Go";
        let channel = "Square Point of Sale";
        if (site.name === "Ancoats" && hour >= 11 && hour <= 15 && rnd() < 0.35) { dining = channel = rnd() < 0.6 ? "Deliveroo" : "Uber Eats"; }
        const lines = [drinks[Math.floor(rnd() * drinks.length)]];
        if (rnd() < (hour >= 11 && hour <= 14 ? 0.75 : 0.4) || channel !== "Square Point of Sale") lines.push(pick(food));
        if (rnd() < 0.2) lines.push(pick(drinks));
        // Promo code on the whole ticket
        let code = null, pct = 0;
        const c = CAMPAIGNS.find((x) => date >= x.from && date <= x.to && rnd() < x.rate);
        if (c && channel === "Square Point of Sale") { code = c.code; pct = c.pct; }
        else if (rnd() < 0.045) { code = "FRIENDS"; pct = 0.5; } // untracked "mates rates" code
        for (const [cat, item, price] of lines) {
          const qty = rnd() < 0.08 ? 2 : 1;
          const gross = price * qty * (channel === "Square Point of Sale" ? 1 : 1.0);
          const disc = Math.round(gross * pct * 100) / 100;
          const net = gross - disc;
          const tax = Math.round((net / 6) * 100) / 100;
          salesRows.push([dmy(d), `${pad(hour)}:${pad(min)}:${pad(sec)}`, "Europe/London", cat, item, qty, "Regular", "", "", gbp(gross), disc ? gbp(-disc) : "£0.00", code ?? "", gbp(net), gbp(tax), id, `P${id}`, site.name === "Ancoats" ? "Ancoats iPad" : "NQ Till 1", site.name, dining, channel]);
        }
      }
    }
  }
}
// Real exports aren't clean: duplicate a few rows (the "exported twice" problem) and add a footer-ish blank line.
for (let i = 0; i < 6; i++) salesRows.push(salesRows[1 + Math.floor(rnd() * 200)]);
writeFileSync(join(OUT, "square-item-sales.csv"), "﻿" + csv(salesRows));

/* ---------- 2. Deputy-style timesheets ---------- */
const STAFF = ["Aisha Khan", "Tom Bradley", "Priya Patel", "Liam O'Connor", "Sofia Rossi", "Jake Turner", "Mei Chen", "Callum Reid", "Hannah Walsh", "Ollie Grant", "Zara Ahmed", "Ben Hughes"];
const rate = Object.fromEntries(STAFF.map((s, i) => [s, i < 3 ? 14.5 : 12.71]));
const tsRows = [["Employee", "Location", "Area", "Date", "Start Time", "End Time", "Meal Break", "Total Time", "Base Rate", "Total Cost", "Status"]];
const ROTA = {
  "Northern Quarter": [["Barista", "06:45", "15:15"], ["Barista", "07:30", "15:30"], ["Kitchen", "07:30", "15:00"], ["FOH", "11:00", "18:00"], ["Barista", "13:00", "18:00"]],
  Ancoats: [["Barista", "06:45", "14:45"], ["Kitchen", "08:00", "15:00"], ["FOH", "11:00", "17:00"]],
};
for (const d of days) {
  for (const site of SITES) {
    const rota = [...ROTA[site.name]];
    if (dow(d) >= 5) rota.push(["FOH", "09:00", "15:00"]);
    if (site.name === "Ancoats" && dow(d) < 5) rota.push(["Barista", "12:00", "17:00"]); // weekday afternoon cover the trade doesn't need
    if (dow(d) === 6) rota.push(["Barista", "12:00", site.name === "Ancoats" ? "17:00" : "18:00"]); // Sunday afternoon overstaffing
    rota.forEach(([area, s, e], i) => {
      const person = STAFF[(i + (site.name === "Ancoats" ? 6 : 0) + dow(d)) % STAFF.length];
      const [sh, sm] = s.split(":").map(Number), [eh, em] = e.split(":").map(Number);
      const late = rnd() < 0.15 ? 15 : 0; // clocked out late
      const mins = eh * 60 + em + late - (sh * 60 + sm);
      const brk = mins > 360 ? 30 : 0;
      const hrs = (mins - brk) / 60;
      const endM = eh * 60 + em + late;
      tsRows.push([person, site.name, area, dmy(d), s, `${pad(Math.floor(endM / 60))}:${pad(endM % 60)}`, brk ? "0:30" : "0:00", hrs.toFixed(2), gbp(rate[person]), gbp(hrs * rate[person] * 1.13), "Approved"]);
    });
  }
}
writeFileSync(join(OUT, "deputy-timesheets.csv"), csv(tsRows));

/* ---------- 3. Overheads (a typical owner's spreadsheet) ---------- */
writeFileSync(join(OUT, "overheads.csv"), csv([
  ["Expense", "Supplier", "Amount", "Billing", "Site", "Date paid"],
  ["Rent", "Bruntwood", "£3,450.00", "Monthly", "Northern Quarter", "01/11/2026"],
  ["Rent", "Ancoats Dev Ltd", "£2,150.00", "Monthly", "Ancoats", "01/11/2026"],
  ["Business rates", "Manchester City Council", "£4,200.00", "Annual", "", "01/04/2026"],
  ["Energy", "British Gas Business", "£1,240.00", "Monthly", "", "15/11/2026"],
  ["Insurance", "Hiscox", "£1,980.00", "Annual", "", "12/03/2026"],
  ["Software - POS", "Square", "£79.00", "Monthly", "", "03/11/2026"],
  ["Software - rota", "Deputy", "£64.00", "Monthly", "", "03/11/2026"],
  ["Software - accounting", "Xero", "£47.00", "Monthly", "", "03/11/2026"],
  ["Music licence", "PPL PRS", "£620.00", "Annual", "", "20/01/2026"],
  ["Accountant", "Smith & Co", "£900.00", "Quarterly", "", "30/09/2026"],
  ["Waste collection", "Biffa", "£48.00", "Weekly", "", "06/11/2026"],
  ["Coffee machine lease", "La Marzocco Finance", "£185.00", "Monthly", "Northern Quarter", "01/11/2026"],
  ["Broadband", "BT Business", "£42.00", "Monthly", "", "08/11/2026"],
  ["Card fees", "Square", "1.75%", "Monthly", "", ""], // not an amount: shows up as a row error
]));

/* ---------- 4. Marketing spend ---------- */
writeFileSync(join(OUT, "marketing.csv"), csv([
  ["Platform", "Campaign name", "Amount spent (GBP)", "Starts", "Ends", "Promo code", "Link clicks"],
  ["Instagram", "Autumn menu – 10% off", "180.00", "2026-10-26", "2026-11-15", "INSTA10", "1240"],
  ["Print", "Flyers – NQ offices", "420.00", "2026-11-02", "2026-11-22", "flyer5", ""],
  ["Student fair", "Freshers stall + UNI20", "150.00", "2026-10-19", "2026-11-08", "UNI20", ""],
  ["Google Ads", "Coffee near me", "310.00", "2026-10-19", "2026-11-29", "", "860"],
]));

/* ---------- 5. A messy restaurant till export (unknown format → AI or manual mapping) ---------- */
const DISHES = [["Starter", "Burrata", 9.5], ["Starter", "Calamari", 8.75], ["Main", "Rigatoni Ragu", 16.5], ["Main", "Seabass", 21], ["Main", "Margherita", 12.5], ["Dessert", "Tiramisu", 7.5], ["Drinks", "House Red 175ml", 7.2], ["Drinks", "Peroni", 5.8], ["Drinks", "Negroni", 10.5]];
const messy = [["Bill No.", "Opened", "Table / Type", "Menu Item", "Course", "Qty", "Line Total (inc VAT)", "Disc £", "Paid By", "Server"]];
let bill = 4100;
for (const d of days.slice(0, 14)) {
  if (dow(d) === 0) continue; // closed Mondays
  const covers = poisson(dow(d) >= 4 ? 24 : 12);
  for (let b = 0; b < covers; b++) {
    bill++;
    const hour = 17 + Math.floor(rnd() * 5), min = Math.floor(rnd() * 60);
    const h12 = hour > 12 ? hour - 12 : hour;
    const opened = `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${String(d.getUTCFullYear()).slice(2)} ${h12}:${pad(min)} PM`;
    const type = rnd() < 0.2 ? pick(["Deliveroo", "Takeaway"]) : `T${1 + Math.floor(rnd() * 14)}`;
    const n = 2 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const [course, dish, price] = pick(DISHES);
      const disc = rnd() < 0.05 ? (price * 0.25).toFixed(2) : "";
      messy.push([`#${bill}`, opened, type, dish, course, "1", price.toFixed(2), disc, type === "Deliveroo" ? "Deliveroo" : pick(["Card", "Card", "Cash", "Amex"]), pick(["Gio", "Martina", "Sam"])]);
    }
  }
}
writeFileSync(join(OUT, "messy-restaurant-till.csv"), csv(messy));

console.log(`sales rows ${salesRows.length - 1}, shifts ${tsRows.length - 1}, messy rows ${messy.length - 1} → ${OUT}`);
