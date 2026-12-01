// @ts-check
import { afterEach, describe, expect, it } from "vitest";
import { buildTerms, monthDayYear, termName } from "@/features/admin/school-years.js";
import { addSchoolDays, schoolDays } from "@/lib/calendar-rules.js";
import { floorLabel, floorOf, roomsByFloor } from "@/features/schedule/places.js";
import { depEdEmailError, passwordError, readableNameError } from "./forms.js";
import { roleWithScope } from "./navigation.js";
import { matchRoute, redirectFor } from "@/router.js";
import { session } from "@/state/session.js";

afterEach(() => {
  session.user = null;
});


describe("school year terms (never hard-coded to 3 or to the word Term)", () => {
  it("names each part from the school year's own word", () => {
    expect(termName(1, "Semester")).toBe("Second Semester");
    expect(termName(3, "Quarter")).toBe("Fourth Quarter");
  });

  it("splits the school year evenly, from its first day to its last (Dec 1, 2026)", () => {
    const terms = buildTerms(3, "Term", "2027-06-07", "2028-03-31");
    expect(terms.map(({ name }) => name)).toEqual(["First Term", "Second Term", "Third Term"]);
    expect(terms[0].start_date).toBe("2027-06-07");
    expect(terms[2].end_date).toBe("2028-03-31");
    // 215 school days: the first terms take the day left over.
    expect(terms.map((term) => schoolDays(term.start_date, term.end_date))).toEqual([72, 72, 71]);
    // One after another, with no school day between them.
    expect(terms[1].start_date).toBe(addSchoolDays(terms[0].end_date, 2));
  });

  it("shows dates as day/month/year", () => {
    expect(monthDayYear("2027-06-08")).toBe("06/08/2027 · Tuesday");
    expect(monthDayYear("")).toBe("");
  });
});

describe("floor plan", () => {
  it("reads the floor from the room number", () => {
    expect(floorOf("101")).toBe(1);
    expect(floorOf("B-204")).toBe(2);
    expect(floorOf("Library")).toBeNull();
    expect(floorLabel(2)).toBe("2nd floor");
  });

  it("puts the top floor first and other rooms last", () => {
    const floors = roomsByFloor([{ room_number: "101" }, { room_number: "Gym" }, { room_number: "301" }, { room_number: "102" }]);
    expect(floors.map(({ floor }) => floor)).toEqual([3, 1, null]);
    expect(floors[1].rooms).toHaveLength(2);
  });
});

describe("account rules", () => {
  it("takes DepEd emails only", () => {
    expect(depEdEmailError("ana@deped.gov.ph")).toBeNull();
    expect(depEdEmailError("ana@gmail.com")).toBe("Use your official DepEd email (@deped.gov.ph)");
    expect(depEdEmailError("")).toBe("Email is required");
  });

  it("asks for a strong password", () => {
    expect(passwordError("Password123!")).toBeNull();
    expect(passwordError("short")).toMatch(/at least 8/);
    expect(passwordError("password123!")).toMatch(/uppercase/);
    expect(passwordError("Password123")).toMatch(/special/);
  });

  it("sends an account to the Terms, then to its own password, before anything else", () => {
    session.user = /** @type {any} */ ({ role: "teacher", terms_accepted_at: null, privacy_accepted_at: null, must_change_password: true });
    expect(redirectFor(matchRoute("/dashboard")?.route ?? null)).toBe("/accept-terms");
    expect(redirectFor(matchRoute("/accept-terms")?.route ?? null)).toBeNull();

    session.user = /** @type {any} */ ({ role: "teacher", terms_accepted_at: "x", privacy_accepted_at: "x", must_change_password: true });
    expect(redirectFor(matchRoute("/dashboard")?.route ?? null)).toBe("/change-password");
    expect(redirectFor(matchRoute("/accept-terms")?.route ?? null)).toBeNull();

    session.user = /** @type {any} */ ({ role: "teacher", terms_accepted_at: "x", privacy_accepted_at: "x", must_change_password: false });
    expect(redirectFor(matchRoute("/change-password")?.route ?? null)).toBe("/dashboard");
    expect(redirectFor(matchRoute("/reset-password")?.route ?? null)).toBeNull();
  });

  it("lets visitors open the home page and the Guest view", () => {
    expect(redirectFor(matchRoute("/")?.route ?? null)).toBeNull();
    expect(redirectFor(matchRoute("/guest/sections/4")?.route ?? null)).toBeNull();
    expect(redirectFor(matchRoute("/somewhere")?.route ?? null)).toBe("/");
  });
});

describe("names in the lists (tracks, departments, designations, tasks)", () => {
  it("takes real names and short forms in capitals", () => {
    for (const name of ["Science", "Academic", "TechPro", "ICT Coordinator", "SSG", "Teacher III", "Lab Manager (Science)"]) expect(readableNameError(name)).toBeNull();
  });

  it("says what is wrong with letters typed at random, symbols, repeats and copies", () => {
    expect(readableNameError("vffxfszv")).toContain("no vowel");
    expect(readableNameError("vrtgbgvrv")).toContain("no vowel");
    expect(readableNameError("x")).toBe("Type at least 2 characters.");
    expect(readableNameError("Math!!")).toContain("letters and numbers only");
    expect(readableNameError("Saaaaa")).toContain("4 times");
    expect(readableNameError("science", ["Science"])).toBe("This is already in the list.");
  });
});

describe("role badge with the department", () => {
  it("shows which department a Chairperson or Master Teacher schedules", () => {
    expect(roleWithScope({ role: "glc", grade_levels: [{ grade: 8, level: "JHS" }, { grade: 7, level: "JHS" }] })).toEqual({ short: "GLC · JHS", full: "Chairperson, Junior High: Grades 7, 8" });
    expect(roleWithScope({ role: "master_teacher", grade_levels: [{ grade: 11, level: "SHS" }] }).short).toBe("MT · SHS");
    expect(roleWithScope({ role: "super_admin", grade_levels: [] })).toEqual({ short: "Admin", full: "Admin" });
  });
});

