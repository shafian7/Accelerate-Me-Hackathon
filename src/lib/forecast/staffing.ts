import type { ShiftRecord } from "../canonical";
import { addDays, dayDiff, weekday } from "../calendar";
import type { ForecastDay } from "./engine";

/**
 * Turns hourly forecast sales into staff needed per hour, then into shifts.
 * Rule: one person per £X of sales an hour (owner's benchmark), never below the
 * minimum crew. Plans to the most likely sales; flags an on-call person where a
 * busy outcome (90th percentile) would need one more.
 */

export interface PlannedShift {
  start: number; // hour
  end: number; // hour (exclusive)
}

export interface StaffingDay {
  date: string;
  closed: boolean;
  needed: { hour: number; staff: number; onCall: number; usual: number | null }[];
  shifts: PlannedShift[];
  staffHours: number;
  usualStaffHours: number | null;
  wages: number;
  wagePct: number | null;
  change: number | null; // staff-hours vs usual rota (+ = more)
  notes: string[];
}

export interface StaffingPlan {
  days: StaffingDay[];
  costPerStaffHour: number;
  costSource: "rota" | "default";
  totals: { staffHours: number; usualStaffHours: number | null; wages: number; usualWages: number | null; sales: number };
}

const MIN_SHIFT = 3;
const MAX_SHIFT = 8; // longer runs become two shifts (e.g. lunch + evening)
const fmt = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

export function planStaffing(days: ForecastDay[], shifts: ShiftRecord[], splh: number, minStaff: number): StaffingPlan {
  // Usual crew per weekday × hour from the last 4 weeks of rota data.
  const lastShift = shifts.reduce((m, s) => (s.start > m ? s.start : m), "");
  const recent = lastShift ? shifts.filter((s) => dayDiff(s.start.slice(0, 10), lastShift.slice(0, 10)) < 28) : [];
  const usual = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const seen = Array.from({ length: 7 }, () => new Set<string>());
  let cost = 0;
  let hours = 0;
  for (const s of recent) {
    cost += s.cost;
    hours += s.hours;
    let t = s.start;
    for (let guard = 0; t < s.end && guard < 40; guard++) {
      const d = t.slice(0, 10);
      const h = Number(t.slice(11, 13));
      const mins = Math.min(60 - Number(t.slice(14, 16)), dayDiff(d, s.end.slice(0, 10)) * 1440 + Number(s.end.slice(11, 13)) * 60 + Number(s.end.slice(14, 16)) - (h * 60 + Number(t.slice(14, 16))));
      usual[weekday(d)][h] += mins / 60;
      seen[weekday(d)].add(d);
      const next = h === 23 ? `${addDays(d, 1)}T00:00` : `${d}T${String(h + 1).padStart(2, "0")}:00`;
      t = next;
    }
  }
  const usualAt = (dow: number, h: number) => (seen[dow].size ? usual[dow][h] / seen[dow].size : null);
  const costPerStaffHour = hours > 0 ? cost / hours : 12.71 * 1.13;

  const out: StaffingDay[] = days.map((day) => {
    if (day.closed || !day.hours.length) return { date: day.date, closed: true, needed: [], shifts: [], staffHours: 0, usualStaffHours: null, wages: 0, wagePct: null, change: null, notes: ["Closed"] };
    const openHours = day.hours.map((h) => h.hour);
    const from = Math.min(...openHours);
    const to = Math.max(...openHours);
    const needed = [];
    for (let h = from; h <= to; h++) {
      const f = day.hours.find((x) => x.hour === h);
      const staff = Math.max(minStaff, Math.ceil((f?.p50 ?? 0) / splh));
      const busy = Math.max(minStaff, Math.ceil((f?.p90 ?? 0) / splh - 0.5)); // only when clearly more
      const u = usualAt(day.dow, h);
      needed.push({ hour: h, staff, onCall: Math.max(0, busy - staff), usual: u === null ? null : Math.round(u * 10) / 10 });
    }
    const shiftsPlanned = layerShifts(needed.map((n) => n.staff), from, to);
    const staffHours = needed.reduce((a, n) => a + n.staff, 0);
    const usualHours = seen[day.dow].size ? needed.reduce((a, n) => a + (n.usual ?? 0), 0) : null;
    const wages = staffHours * costPerStaffHour;
    const notes: string[] = [];
    const over = needed.filter((n) => n.usual !== null && n.usual - n.staff >= 1);
    const under = needed.filter((n) => n.usual !== null && n.staff - n.usual >= 1);
    if (over.length) notes.push(`Usual rota has more people than needed ${range(over.map((n) => n.hour))}`);
    if (under.length) notes.push(`Usual rota is short ${range(under.map((n) => n.hour))} — add ${Math.max(...under.map((n) => Math.ceil(n.staff - (n.usual ?? 0))))}`);
    const onCall = needed.filter((n) => n.onCall > 0);
    if (onCall.length) notes.push(`Have someone on call ${range(onCall.map((n) => n.hour))} in case it's busy`);
    return {
      date: day.date,
      closed: false,
      needed,
      shifts: shiftsPlanned,
      staffHours,
      usualStaffHours: usualHours === null ? null : Math.round(usualHours * 10) / 10,
      wages,
      wagePct: day.p50 ? wages / day.p50 : null,
      change: usualHours === null ? null : Math.round((staffHours - usualHours) * 10) / 10,
      notes,
    };
  });

  const sumOf = (f: (d: StaffingDay) => number) => out.reduce((a, d) => a + f(d), 0);
  const hasUsual = out.some((d) => d.usualStaffHours !== null);
  return {
    days: out,
    costPerStaffHour,
    costSource: hours > 0 ? "rota" : "default",
    totals: {
      staffHours: sumOf((d) => d.staffHours),
      usualStaffHours: hasUsual ? sumOf((d) => d.usualStaffHours ?? 0) : null,
      wages: sumOf((d) => d.wages),
      usualWages: hasUsual ? sumOf((d) => d.usualStaffHours ?? 0) * costPerStaffHour : null,
      sales: days.reduce((a, d) => a + d.p50, 0),
    },
  };
}

/** Stack shifts: for each staffing level k, every run of hours needing ≥ k people becomes one shift (min 3h). */
function layerShifts(need: number[], from: number, to: number): PlannedShift[] {
  const shifts: PlannedShift[] = [];
  const max = Math.max(...need);
  for (let k = 1; k <= max; k++) {
    let i = 0;
    while (i < need.length) {
      if (need[i] < k) { i++; continue; }
      let j = i;
      while (j + 1 < need.length && need[j + 1] >= k) j++;
      let start = from + i;
      let end = from + j + 1;
      while (end - start < MIN_SHIFT) {
        if (end <= to) end++;
        else if (start > from) start--;
        else break;
      }
      if (end - start > MAX_SHIFT) {
        // Hand over at 17:00 when that leaves two workable shifts, otherwise halfway.
        const cut = 17 - start >= MIN_SHIFT && end - 17 >= MIN_SHIFT && 17 - start <= MAX_SHIFT && end - 17 <= MAX_SHIFT ? 17 : start + Math.ceil((end - start) / 2);
        shifts.push({ start, end: cut }, { start: cut, end });
      } else shifts.push({ start, end });
      i = j + 1;
    }
  }
  return shifts.sort((a, b) => a.start - b.start || a.end - b.end);
}

function range(hours: number[]) {
  const s = [...hours].sort((a, b) => a - b);
  const parts: string[] = [];
  let a = s[0];
  for (let i = 1; i <= s.length; i++) {
    if (i === s.length || s[i] !== s[i - 1] + 1) {
      parts.push(`${fmt(a)}–${fmt(s[i - 1] + 1)}`);
      a = s[i];
    }
  }
  return parts.join(", ");
}
