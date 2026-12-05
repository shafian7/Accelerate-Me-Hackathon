import { describe, expect, it } from "vitest";
import { calendarFeatures, daylightHours, easter, eventsOn, occasionOn, schoolHoliday, upcomingEvents, withCalendar } from "../src/lib/calendar";

describe("UK calendar", () => {
  it("moveable feasts", () => {
    expect(easter(2026)).toBe("2026-04-05");
    expect(easter(2027)).toBe("2027-03-28");
    expect(occasionOn("2026-03-15")).toBe("Mother's Day"); // Laetare Sunday, 3 weeks before Easter
    expect(occasionOn("2026-06-21")).toBe("Father's Day");
    expect(occasionOn("2026-11-27")).toBe("Black Friday");
    expect(occasionOn("2026-02-17")).toBe("Pancake Day");
  });
  it("regional days only where they're celebrated", () => {
    expect(withCalendar({ nation: "england" }, () => occasionOn("2027-01-25"))).toBeNull();
    expect(withCalendar({ nation: "scotland" }, () => occasionOn("2027-01-25"))).toBe("Burns Night");
  });
  it("bank holidays follow the venue's nation", () => {
    const scot = new Set(["2026-11-30"]);
    expect(withCalendar({ nation: "scotland", bankHolidays: scot }, () => calendarFeatures("2026-11-30").bankHoliday)).toBe(1);
    expect(calendarFeatures("2026-11-30").bankHoliday).toBe(0);
  });
  it("school holidays differ between England and Scotland", () => {
    expect(schoolHoliday("2026-07-01", "scotland")).toBe(true);
    expect(schoolHoliday("2026-07-01", "england")).toBe(false);
    expect(schoolHoliday("2026-08-10", "england")).toBe(true);
  });
  it("daylight: long June evenings, short December days in Manchester", () => {
    expect(daylightHours("2026-06-21", 53.48)).toBeGreaterThan(16.5);
    expect(daylightHours("2026-12-21", 53.48)).toBeLessThan(8);
  });
  it("lists the occasions coming up", () => {
    const names = upcomingEvents("2027-02-01", "2027-03-31").map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(["Valentine's Day", "Mother's Day", "Lunar New Year", "Good Friday"]));
    expect(eventsOn("2026-12-24")).toContain("Christmas Eve");
  });
});
