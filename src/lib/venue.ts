/** What we know about the venue itself: where it is, how big, when it opens. */

export type Nation = "england" | "wales" | "scotland" | "northern-ireland";

export interface VenueProfile {
  postcode?: string | null;
  /** Filled from postcodes.io when the postcode is saved. */
  lat?: number | null;
  lon?: number | null;
  nation?: Nation | null;
  /** Local authority / district, e.g. "Manchester". */
  district?: string | null;
  seats?: number | null;
  /** Opening hours per weekday (0 = Monday): "HH:mm" pairs, or null when closed. */
  hours?: ({ open: string; close: string } | null)[] | null;
  /** Hours a week the owner works unpaid in the business. */
  ownerHoursWeekly?: number | null;
  /** Small employers can claim £10,500 a year off employer NI. */
  employmentAllowance?: boolean;
  /** Near a university campus: term dates move trade. */
  studentArea?: boolean;
}

export const NATION_LABELS: Record<Nation, string> = {
  england: "England",
  wales: "Wales",
  scotland: "Scotland",
  "northern-ireland": "Northern Ireland",
};

/** Manchester is where the demos are; real venues set their own postcode. */
export const DEFAULT_VENUE: { lat: number; lon: number; nation: Nation } = { lat: 53.48, lon: -2.24, nation: "england" };

export function openHoursPerWeek(v: VenueProfile | undefined): number | null {
  if (!v?.hours?.length) return null;
  let h = 0;
  for (const d of v.hours) {
    if (!d) continue;
    const [oh, om] = d.open.split(":").map(Number);
    const [ch, cm] = d.close.split(":").map(Number);
    let mins = ch * 60 + cm - (oh * 60 + om);
    if (mins <= 0) mins += 24 * 60;
    h += mins / 60;
  }
  return h;
}
