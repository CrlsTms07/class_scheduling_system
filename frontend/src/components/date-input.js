// @ts-check
/**
 * A date typed or picked as mm/dd/yyyy (team decision, Nov 26, 2026), on every browser. The
 * browser's own date box follows the computer's language (often dd/mm/yyyy), so this is a text box
 * that puts the slashes in by itself, with a calendar button that opens the browser's calendar.
 * The value is still "yyyy-mm-dd" for the API, or "" while it is empty or not a real date.
 */
import { h } from "@/lib/dom.js";
import { icon } from "./icons.js";

/** "2027-06-08" as "06/08/2027"; "" for anything else. @param {string | null | undefined} iso */
export function toMonthDayYear(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [year, month, day] = iso.split("-");
  return `${month}/${day}/${year}`;
}

/** "06/08/2027" as "2027-06-08"; "" when it is not a real date. @param {string} text */
export function fromMonthDayYear(text) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!match) return "";
  const [, month, day, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
}

/** Digits typed as "0608" become "06/08", "06082027" become "06/08/2027". @param {string} text */
export function withSlashes(text) {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("/");
}

/**
 * @param {{ id: string, value?: string | null, label: string, disabled?: boolean, describedBy?: string, onChange?: (iso: string) => void }} props
 * @returns {HTMLElement & { getValue: () => string, isIncomplete: () => boolean, setInvalid: (isInvalid: boolean) => void }}
 */
export function dateInput({ id, value = "", label, disabled = false, describedBy, onChange }) {
  const text = /** @type {HTMLInputElement} */ (
    h("input", {
      id,
      type: "text",
      class: "input pr-14 tabular-nums",
      placeholder: "mm/dd/yyyy",
      inputMode: "numeric",
      autocomplete: "off",
      maxLength: 10,
      disabled,
      "aria-describedby": describedBy,
      value: toMonthDayYear(value),
      oninput: (/** @type {InputEvent} */ event) => {
        // Slashes come by themselves while typing; deleting is left alone, so a slash can be erased.
        if (!(event.inputType ?? "").startsWith("delete")) text.value = withSlashes(text.value);
        native.value = fromMonthDayYear(text.value);
        onChange?.(native.value);
      },
    })
  );
  // The browser's calendar, opened by the button; what is picked is written back as mm/dd/yyyy.
  const native = /** @type {HTMLInputElement} */ (
    h("input", {
      type: "date",
      tabIndex: -1,
      "aria-hidden": "true",
      class: "pointer-events-none absolute bottom-0 right-0 size-px opacity-0",
      value: value ?? "",
      onchange: () => {
        text.value = toMonthDayYear(native.value);
        onChange?.(native.value);
      },
    })
  );
  const button = h(
    "button",
    {
      type: "button",
      class: "btn btn-quiet absolute inset-y-0 right-0 my-auto size-11 p-0",
      disabled,
      "aria-label": `Open the calendar for ${label}`,
      title: "Open the calendar",
      onclick: () => {
        try {
          native.showPicker();
        } catch {
          text.focus();
        }
      },
    },
    icon("calendar", "size-5"),
  );
  const box = h("div", { class: "relative" }, text, native, button);
  return Object.assign(box, {
    getValue: () => fromMonthDayYear(text.value),
    /** Something is typed but it is not a whole, real date yet. */
    isIncomplete: () => text.value.trim() !== "" && fromMonthDayYear(text.value) === "",
    /** @param {boolean} isInvalid */
    setInvalid: (isInvalid) => {
      text.setAttribute("aria-invalid", String(isInvalid));
      text.classList.toggle("border-danger", isInvalid);
    },
  });
}
