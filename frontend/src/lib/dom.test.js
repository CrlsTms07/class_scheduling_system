// @ts-check
import { describe, expect, it } from "vitest";
import { h, replace } from "./dom.js";

describe("replace", () => {
  it("keeps the focus and caret of a field drawn again, so typing goes on (Nov 30, 2026)", () => {
    const area = h("div");
    document.body.append(area);
    const search = /** @type {HTMLInputElement} */ (h("input", { type: "search" }));
    replace(area, search);
    search.focus();
    search.value = "Math";
    search.setSelectionRange(4, 4);

    replace(area, h("p", null, "results"), search);

    expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(4);
    area.remove();
  });
});
