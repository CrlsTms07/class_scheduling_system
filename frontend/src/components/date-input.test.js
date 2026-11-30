// @ts-check
import { describe, expect, it } from "vitest";
import { dateInput, fromMonthDayYear, toMonthDayYear, withSlashes } from "./date-input.js";

describe("dates as mm/dd/yyyy (Nov 26, 2026)", () => {
  it("shows and reads month/day/year, and keeps yyyy-mm-dd for the API", () => {
    expect(toMonthDayYear("2027-06-08")).toBe("06/08/2027");
    expect(toMonthDayYear("")).toBe("");
    expect(fromMonthDayYear("06/08/2027")).toBe("2027-06-08");
    // Not a real date, or not whole yet.
    expect(fromMonthDayYear("02/30/2027")).toBe("");
    expect(fromMonthDayYear("13/01/2027")).toBe("");
    expect(fromMonthDayYear("06/08/20")).toBe("");
  });

  it("puts the slashes in while typing", () => {
    expect(withSlashes("06")).toBe("06");
    expect(withSlashes("0608")).toBe("06/08");
    expect(withSlashes("06082027")).toBe("06/08/2027");
    expect(withSlashes("06/08/2027999")).toBe("06/08/2027");
  });

  it("says when a typed date is not whole yet", () => {
    const changes = /** @type {string[]} */ ([]);
    const box = dateInput({ id: "d", label: "First day", value: "2027-06-08", onChange: (iso) => changes.push(iso) });
    const input = /** @type {HTMLInputElement} */ (box.querySelector("input[type=text]"));
    expect(input.value).toBe("06/08/2027");
    expect(box.getValue()).toBe("2027-06-08");

    input.value = "0701";
    input.dispatchEvent(new Event("input"));
    expect(input.value).toBe("07/01");
    expect(box.isIncomplete()).toBe(true);
    expect(changes.at(-1)).toBe("");
  });
});
