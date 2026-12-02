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

  it("keeps the focus when the new layout is built around the same box before it is shown (Dec 2, 2026)", () => {
    const area = h("div");
    document.body.append(area);
    const search = /** @type {HTMLInputElement} */ (h("input", { type: "search" }));
    replace(area, h("div", null, search));
    search.focus();
    search.value = "Math";
    search.setSelectionRange(2, 2);

    // h() moves the box into the new layout at once, which takes its focus away.
    const next = h("div", null, h("p", null, "results"), search);
    replace(area, next);

    expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(2);
    area.remove();
  });

  it("hands the focus, text and caret to a search box drawn anew, so holding Backspace goes on (Dec 2, 2026)", () => {
    const area = h("div");
    document.body.append(area);
    const box = () => /** @type {HTMLInputElement} */ (h("input", { type: "search", "aria-label": "Search Monday" }));
    const old = box();
    replace(area, old);
    old.focus();
    old.value = "Mat";
    old.setSelectionRange(3, 3);

    const fresh = box();
    replace(area, h("p", null, "results"), fresh);

    expect(document.activeElement).toBe(fresh);
    expect(fresh.value).toBe("Mat");
    expect(fresh.selectionStart).toBe(3);
    area.remove();
  });
});
