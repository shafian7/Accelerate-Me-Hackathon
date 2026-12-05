"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { VenueProfile } from "@/lib/venue";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DEFAULT_HOURS = DAYS.map(() => ({ open: "12:00", close: "22:00" }));

/** Postcode (→ local weather, bank holidays, school holidays), seats, hours and a few payroll facts. */
export function VenueForm({ venue, readOnly }: { venue: VenueProfile; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [postcode, setPostcode] = useState(venue.postcode ?? "");
  const [seats, setSeats] = useState(venue.seats?.toString() ?? "");
  const [owner, setOwner] = useState(venue.ownerHoursWeekly?.toString() ?? "");
  const [hours, setHours] = useState<({ open: string; close: string } | null)[]>(venue.hours?.length === 7 ? venue.hours : DEFAULT_HOURS);
  const [ea, setEa] = useState(venue.employmentAllowance ?? true);
  const [student, setStudent] = useState(venue.studentArea ?? false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = () =>
    start(async () => {
      setMsg(null);
      const num = (s: string) => (s.trim() === "" ? null : Number(s));
      const res = await fetch("/api/venue", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postcode: postcode.trim() || null, seats: num(seats), ownerHoursWeekly: num(owner), hours, employmentAllowance: ea, studentArea: student }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: j.error ?? "Couldn't save" });
      setMsg({ ok: true, text: j.venue?.district ? `Saved — ${j.venue.district}. Weather and holidays now follow your venue.` : "Saved." });
      router.refresh();
    });

  const setDay = (i: number, v: { open: string; close: string } | null) => setHours(hours.map((h, j) => (j === i ? v : h)));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="label">Postcode</span>
          <input className="input uppercase" value={postcode} onChange={(e) => setPostcode(e.target.value)} placeholder="M14 5TQ" maxLength={10} disabled={readOnly} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Seats</span>
          <input className="input" type="number" min={0} value={seats} onChange={(e) => setSeats(e.target.value)} placeholder="60" disabled={readOnly} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Your own unpaid hours / week</span>
          <input className="input" type="number" min={0} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="50" disabled={readOnly} />
        </label>
      </div>
      <div>
        <span className="label">Opening hours</span>
        <div className="mt-1 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {DAYS.map((d, i) => (
            <div key={d} className="flex items-center gap-1.5 text-sm">
              <label className="flex w-14 items-center gap-1"><input type="checkbox" checked={hours[i] !== null} disabled={readOnly} onChange={(e) => setDay(i, e.target.checked ? { open: "12:00", close: "22:00" } : null)} />{d}</label>
              {hours[i] ? (
                <>
                  <input className="input w-[5.5rem] px-1.5 py-1" type="time" value={hours[i]!.open} disabled={readOnly} onChange={(e) => setDay(i, { ...hours[i]!, open: e.target.value })} />
                  <span>–</span>
                  <input className="input w-[5.5rem] px-1.5 py-1" type="time" value={hours[i]!.close} disabled={readOnly} onChange={(e) => setDay(i, { ...hours[i]!, close: e.target.value })} />
                </>
              ) : <span className="text-stone-400">Closed</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={ea} disabled={readOnly} onChange={(e) => setEa(e.target.checked)} />We claim the Employment Allowance (£10,500 off employer NI)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={student} disabled={readOnly} onChange={(e) => setStudent(e.target.checked)} />Near a university (term dates matter)</label>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn" onClick={save} disabled={pending || readOnly}>{pending ? "Saving…" : "Save venue"}</button>
        {readOnly && <span className="text-xs text-stone-500">Demo venue — sign up to set your own.</span>}
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-800" : "text-red-700"}`}>{msg.text}</span>}
      </div>
      <p className="text-xs text-stone-500">Only the postcode is sent out (to postcodes.io) to find your area. It sets local weather, your nation&apos;s bank and school holidays, and daylight hours.</p>
    </div>
  );
}
