// @ts-check
/**
 * Ways to start a schedule, all from "New schedule" (team decision, Nov 17, 2026): build it on a
 * timetable or copy another term's schedule. Schedules are never imported from a file (beneficiary
 * review, Nov 20, 2026). Plus "Add section" on a room card.
 */
import { h, replace } from "@/lib/dom.js";
import { openDialog, setBusy } from "@/components/dialog.js";
import { icon } from "@/components/icons.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { toast } from "@/components/toast.js";
import { errorMessage } from "@/api/client.js";
import { copySchedule } from "@/api/schedule.js";
import { STATUS_LABELS } from "@/lib/schedule.js";
import { copyScopes, copySummaryLines, scopeToInput } from "@/lib/schedule-map.js";
import { termWord } from "@/state/term.js";

/**
 * @typedef {import("@/state/term.js").Term} Term
 * @typedef {import("@/lib/schedule-map.js").SectionSummary} SectionSummary
 */

/**
 * Copy another term's schedule: choose, review what would happen, then confirm.
 * @param {{ term: Term, otherTerms: Term[], sections: SectionSummary[] }} props
 */
export function openCopyDialog({ term, otherTerms, sections }) {
  const choice = { fromTermId: otherTerms[0].id, scope: "all", fillSubjects: true };
  /** @type {import("@/lib/schedule-map.js").CopyResult | null} */
  let review = null;
  const reviewArea = h("div", { "aria-live": "polite" });
  const errorArea = h("div", { role: "alert" });

  const fill = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox", checked: true, class: "mt-0.5 size-5 shrink-0 accent-[var(--brand)]", onchange: () => { choice.fillSubjects = fill.checked; outdated(); } }));
  const action = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "btn btn-primary", onclick: () => send() }, "Review"));

  const outdated = () => {
    review = null;
    reviewArea.replaceChildren();
    action.textContent = "Review";
    action.hidden = false;
  };

  const send = async () => {
    const isReview = review === null;
    errorArea.replaceChildren();
    setBusy(action, true, isReview ? "Checking..." : "Copying...");
    try {
      const result = await copySchedule(term.id, { from_term_id: choice.fromTermId, ...scopeToInput(choice.scope), fill_subjects: choice.fillSubjects, preview: isReview });
      setBusy(action, false);
      const lines = copySummaryLines(result);
      if (isReview) {
        review = result;
        replace(reviewArea, h("div", { class: "space-y-1 rounded-lg border border-warning/40 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100" }, h("p", { class: "font-medium" }, result.entries > 0 ? "This is what will happen:" : "There is nothing to copy."), lines.map((line) => h("p", null, line))));
        action.textContent = "Confirm copy";
        action.hidden = result.entries === 0;
      } else {
        toast.success(result.entries > 0 ? `Copied ${result.entries} periods. Open each section to finish it.` : "Nothing was copied.");
        close();
      }
    } catch (error) {
      setBusy(action, false);
      replace(errorArea, h("p", { class: "rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" }, errorMessage(error)));
      toast.error(error);
    }
  };

  const { close } = openDialog({
    title: `Copy from another ${termWord(term)}`,
    description: `Starts ${term.name} with the same days, times and rooms. Sections that already have a schedule in ${term.name} stay as they are.`,
    body: h(
      "div",
      { class: "space-y-4" },
      errorArea,
      searchableSelect({ label: "Copy from", value: choice.fromTermId, options: otherTerms.map(({ id, name }) => ({ value: id, label: name })), onChange: (value) => { choice.fromTermId = Number(value); outdated(); } }),
      searchableSelect({ label: "Which sections", value: choice.scope, options: copyScopes(sections), onChange: (value) => { choice.scope = String(value); outdated(); } }),
      h("label", { class: "flex min-h-11 items-start gap-3 rounded-lg border p-3 text-sm" }, fill, h("span", null, `Also copy the teachers, and fill in subjects that continue to ${term.name}. Otherwise every period becomes an open slot.`)),
      reviewArea,
    ),
    footer: [h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, "Cancel"), action],
  });
}
