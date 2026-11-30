// @ts-check
import { describe, expect, it } from "vitest";
import { sessionChoices, shiftChoices, shiftHoursProblem, shiftHoursText } from "./shifts.js";

describe("session hours (Nov 22 and Nov 25, 2026)", () => {
  const am = { from: "06:00", to: "12:20", name: "AM session" };
  const pm = { from: "12:20", to: "18:30", name: "PM session" };

  it("says, in the server's words, when a row runs past the session", () => {
    expect(shiftHoursProblem(am, "11:35", "12:20")).toBeNull();
    expect(shiftHoursProblem(am, "11:45", "12:30")).toBe("The AM session ends at 12:20 PM, so a row cannot end at 12:30 PM.");
    expect(shiftHoursProblem(am, "05:30", "06:15")).toBe("The AM session starts at 6:00 AM, so a row cannot start at 5:30 AM.");
    expect(shiftHoursProblem(pm, "12:00", "12:40")).toBe("The PM session starts at 12:20 PM, so a row cannot start at 12:00 PM.");
    // The Mid-Shift has no limit.
    expect(shiftHoursProblem(null, "05:00", "23:00")).toBeNull();
  });

  it("names the hours for the page", () => {
    expect(shiftHoursText(am)).toBe("AM session: 6:00 AM – 12:20 PM");
    expect(shiftHoursText(pm)).toBe("PM session: 12:20 PM – 6:30 PM");
    expect(shiftHoursText(null)).toBeNull();
  });
});

describe("sessions and shifts (Nov 25, 2026)", () => {
  it("gives Junior High an AM and a PM session only, and Senior High the Mid-Day Session too, never AM & PM", () => {
    expect(sessionChoices("JHS")).toEqual({ AM: "AM Session", PM: "PM Session" });
    expect(sessionChoices("SHS")).toEqual({ AM: "AM Session", PM: "PM Session", PART_TIME: "Mid-Day Session" });
  });

  it("keeps AM & PM Sessions for teachers, and no Mid-Day Session for the Chairperson's", () => {
    // No "Whole day" anywhere (Nov 25, 2026): a teacher of both sessions is "AM & PM Sessions".
    expect(Object.values(shiftChoices("super_admin"))).toEqual(["AM Session", "PM Session", "AM & PM Sessions", "Mid-Day Session"]);
    expect(Object.keys(shiftChoices("super_admin"))).toEqual(["AM", "PM", "WHOLE_DAY", "PART_TIME"]);
    expect(Object.keys(shiftChoices("glc"))).toEqual(["AM", "PM", "WHOLE_DAY"]);
  });
});
