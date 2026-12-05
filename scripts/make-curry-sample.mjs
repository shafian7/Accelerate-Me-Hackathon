// Two years of hourly sales for a Rusholme (Curry Mile) restaurant, driven by REAL Manchester
// weather (Open-Meteo) plus Ramadan/Eid, term time, paydays and bank holidays.
// The effects below are invented for the demo; the weather is real. Seeded and repeatable.
// Usage: node scripts/make-curry-sample.mjs
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

let seed = 77;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const poisson = (l) => {
  if (l > 40) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss()));
  let L = Math.exp(-l), k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L);
  return k - 1;
};
const pad = (n) => String(n).padStart(2, "0");
const OUT = join(process.cwd(), "public", "samples");
mkdirSync(OUT, { recursive: true });

const FROM = "2025-01-01";
const TO = "2026-12-04";
const q = "latitude=53.45&longitude=-2.22&daily=temperature_2m_max,precipitation_sum&timezone=Europe%2FLondon";
const weather = {};
for (const url of [
  `https://archive-api.open-meteo.com/v1/archive?${q}&start_date=${FROM}&end_date=2026-11-28`,
  `https://api.open-meteo.com/v1/forecast?${q}&past_days=14&forecast_days=1`,
]) {
  const j = await (await fetch(url)).json();
  j.daily.time.forEach((t, i) => {
    if (j.daily.temperature_2m_max[i] !== null) weather[t] = { t: j.daily.temperature_2m_max[i], r: j.daily.precipitation_sum[i] ?? 0 };
  });
}

const BANK = new Set(["2025-01-01", "2025-04-18", "2025-04-21", "2025-05-05", "2025-05-26", "2025-08-25", "2025-12-25", "2025-12-26", "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31"]);
const RAMADAN = [["2025-03-01", "2025-03-30"], ["2026-02-18", "2026-03-20"]];
const ADHA = ["2025-06-06", "2026-05-27"];
const DIWALI = ["2025-10-20", "2026-11-08"];
const TERMS = [["2025-01-27", "2025-04-04"], ["2025-04-28", "2025-06-06"], ["2025-09-22", "2025-12-12"], ["2026-01-26", "2026-03-27"], ["2026-04-20", "2026-06-05"], ["2026-09-21", "2026-12-11"]];
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const diff = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
const add = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
const dow = (d) => (new Date(ms(d)).getUTCDay() + 6) % 7;
const lastFri = (d) => { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)); while (x.getUTCDay() !== 5) x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

const BASE = [62, 66, 72, 88, 140, 162, 124]; // orders/day Mon..Sun
const HOURS = { 12: 5, 13: 6, 14: 4, 15: 3, 16: 4, 17: 8, 18: 12, 19: 15, 20: 15, 21: 12, 22: 9 };
const CHANNELS = [["Dine In", 0.45, 24], ["Collection", 0.2, 21], ["Deliveroo", 0.17, 27], ["Uber Eats", 0.1, 27], ["Just Eat", 0.08, 25]];

const rows = [["Business Date", "Hour", "Order Type", "Orders", "Sales (inc VAT)"]];
for (let d = FROM; d <= TO; d = add(d, 1)) {
  const md = d.slice(5);
  if (md === "12-25") continue; // closed Christmas Day
  const w = weather[d] ?? { t: 12, r: 1 };
  let day = BASE[dow(d)] * (1 + 0.08 * (diff(FROM, d) / 365)); // growth
  if (TERMS.some(([a, b]) => d >= a && d <= b)) day *= 1.15;
  if (d === lastFri(d) || diff(lastFri(d), d) === 1) day *= 1.1;
  if (BANK.has(d)) day *= 1.15;
  if (md >= "12-01" && md <= "12-23") day *= 1.12;
  if (md === "12-24") day *= 0.7;
  if (md === "12-26") day *= 0.6;
  if (DIWALI.includes(d)) day *= 1.3;
  const ram = RAMADAN.find(([a, b]) => d >= a && d < b);
  const fitr = RAMADAN.map((r) => diff(r[1], d)).find((x) => Math.abs(x) <= 2);
  const adha = ADHA.map((x) => diff(x, d)).find((x) => Math.abs(x) <= 2);
  if (fitr === -1) day *= 1.4;
  if (fitr === 0) day *= 2.3;
  if (fitr === 1) day *= 1.6;
  if (fitr === 2) day *= 1.2;
  if (adha === 0) day *= 1.9;
  if (adha === 1) day *= 1.4;
  if (ram) day *= 1.05;
  day *= Math.exp(0.08 * gauss()); // everyday noise

  const rainy = w.r >= 5, cold = w.t < 4, warm = w.t > 22;
  for (const [hs, share] of Object.entries(HOURS)) {
    const h = Number(hs);
    let hourly = day * (share / 93);
    if (ram) hourly *= h < 17 ? 0.35 : h >= 19 ? 1.55 : 0.9; // iftar shifts trade to late evening
    for (const [name, chShare, aov] of CHANNELS) {
      let x = hourly * chShare;
      const delivery = name !== "Dine In" && name !== "Collection";
      if (rainy) x *= delivery ? 1.3 : name === "Dine In" ? 0.82 : 0.95;
      if (cold && delivery) x *= 1.12;
      if (warm && name === "Dine In") x *= 1.06;
      const orders = poisson(x);
      if (!orders) continue;
      const value = orders * aov * Math.exp(0.12 * gauss());
      rows.push([`${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`, `${pad(h)}:00`, name, orders, value.toFixed(2)]);
    }
  }
}
writeFileSync(join(OUT, "curry-house-sales-by-hour.csv"), rows.map((r) => r.join(",")).join("\r\n") + "\r\n");

// Rota for the last 8 weeks: same crew every night, so quiet nights are overstaffed.
const STAFF = ["Imran", "Bilal", "Sana", "Yusuf", "Hamza", "Ayesha", "Tariq", "Nadia", "Omar", "Zain"];
const rota = [["Staff", "Role", "Date", "Start", "Finish", "Hourly Rate"]];
const SHIFTS = [["Chef", "16:00", "23:30", 15.5], ["Chef", "16:00", "23:30", 14.0], ["Kitchen porter", "17:00", "23:30", 12.71], ["Chef", "11:30", "16:00", 14.0], ["Waiter", "12:00", "16:00", 12.71], ["Waiter", "17:00", "23:00", 12.71], ["Waiter", "17:00", "23:00", 12.71], ["Waiter", "17:00", "23:00", 12.71], ["Delivery packer", "17:00", "23:00", 12.71]];
for (let d = add(TO, -55); d <= TO; d = add(d, 1)) {
  SHIFTS.forEach(([role, s, e, rate], i) => {
    rota.push([STAFF[(i + dow(d)) % STAFF.length], role, `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`, s, e, rate.toFixed(2)]);
  });
  // Weekend extras: still too few for the busiest Saturdays
  if (dow(d) >= 4) {
    const ds = `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    rota.push(["Nadia", "Waiter", ds, "17:00", "23:00", "12.71"], ["Omar", "Chef", ds, "17:00", "23:30", "14.00"], ["Zain", "Waiter", ds, "18:00", "23:00", "12.71"], ["Ayesha", "Delivery packer", ds, "18:00", "22:00", "12.71"], ["Hamza", "Waiter", ds, "12:00", "16:00", "12.71"]);
  }
}
writeFileSync(join(OUT, "curry-house-rota.csv"), rota.map((r) => r.join(",")).join("\r\n") + "\r\n");

console.log(`curry sales rows ${rows.length - 1}, rota ${rota.length - 1}, weather days ${Object.keys(weather).length}`);
