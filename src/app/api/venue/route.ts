import { NextResponse } from "next/server";
import { z } from "zod";
import { lookupPostcode } from "@/lib/context";
import { activeDemo, updateWorkspace } from "@/lib/store";
import type { VenueProfile } from "@/lib/venue";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schema = z.object({
  postcode: z.string().trim().max(10).nullable().optional(),
  seats: z.number().int().min(0).max(5000).nullable().optional(),
  hours: z.array(z.object({ open: time, close: time }).nullable()).length(7).nullable().optional(),
  ownerHoursWeekly: z.number().min(0).max(120).nullable().optional(),
  employmentAllowance: z.boolean().optional(),
  studentArea: z.boolean().optional(),
});

/** Saves the venue profile. A new postcode is looked up (postcodes.io) for its location and nation. */
export async function PUT(req: Request) {
  if (await activeDemo()) return NextResponse.json({ error: "This is a demo, so nothing can be saved." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid venue details" }, { status: 400 });
  const { postcode, ...rest } = parsed.data;
  const patch: Partial<VenueProfile> = { ...rest };
  if (postcode !== undefined) {
    if (!postcode) Object.assign(patch, { postcode: null, lat: null, lon: null, nation: null, district: null });
    else {
      const found = await lookupPostcode(postcode);
      if (!found) return NextResponse.json({ error: "We couldn't find that postcode. Check it and try again." }, { status: 400 });
      Object.assign(patch, { postcode: found.postcode, lat: found.lat, lon: found.lon, nation: found.nation, district: found.district });
    }
  }
  const venue = await updateWorkspace((ws) => {
    ws.settings.venue = { ...(ws.settings.venue ?? {}), ...patch };
    return ws.settings.venue;
  });
  return NextResponse.json({ venue });
}
