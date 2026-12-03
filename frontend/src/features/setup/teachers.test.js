// @ts-check
import { describe, expect, it } from "vitest";
import { likelySameTeacher } from "./teachers.js";

describe("likelySameTeacher (one record per teacher, Dec 3, 2026)", () => {
  const listed = { first_name: "J.", middle_name: null, last_name: "Baculod", suffix: null };
  it("matches the same whole name, or one written with an initial", () => {
    expect(likelySameTeacher(listed, { first_name: "Jeiel", last_name: "baculod" })).toBe(true);
    expect(likelySameTeacher({ first_name: "Ana", last_name: "Reyes" }, { first_name: " ana ", last_name: "REYES" })).toBe(true);
  });
  it("lets a shared first or last name, or another middle name, through", () => {
    expect(likelySameTeacher(listed, { first_name: "Marco", last_name: "Baculod" })).toBe(false);
    expect(likelySameTeacher({ first_name: "Ana", last_name: "Reyes" }, { first_name: "Ana", last_name: "Cruz" })).toBe(false);
    expect(likelySameTeacher({ first_name: "Ben", middle_name: "Diaz", last_name: "Lopez" }, { first_name: "Ben", middle_name: "Santos", last_name: "Lopez" })).toBe(false);
  });
});
