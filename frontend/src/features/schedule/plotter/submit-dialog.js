// @ts-check
/**
 * Submit for approval. Every flag, red or amber, is fixed first (team decision, Nov 25, 2026: no more
 * "acknowledging", so the Admin only gets schedules without problems). The flags show on the plotter
 * while the classes are placed; here they are listed once more with how to fix each, and Submit
 * stays off until there are none. A note can go to the Admin.
 */
import { h, uid } from "@/lib/dom.js";
import { openDialog, setBusy } from "@/components/dialog.js";
import { toast } from "@/components/toast.js";
import { submitSchedule } from "@/api/schedule.js";
import { FLAG_FIXES } from "@/lib/schedule.js";

/**
 * @param {{ plotter: import("@/lib/schedule.js").Plotter, termId: number }} props
 */
export function openSubmitDialog({ plotter, termId }) {
  const flags = plotter.flags;
  const noteId = uid("note");
  const note = /** @type {HTMLTextAreaElement} */ (h("textarea", { id: noteId, rows: 2, class: "input py-2" }));

  const submit = /** @type {HTMLButtonElement} */ (
    h(
      "button",
      {
        type: "button",
        class: "btn btn-primary",
        disabled: flags.length > 0,
        onclick: async () => {
          setBusy(submit, true, "Submitting...");
          try {
            await submitSchedule(termId, plotter.section.id, { note: note.value.trim() || undefined });
            toast.success(`${plotter.section.label} was sent to the Admin for approval.`);
            close();
          } catch (error) {
            toast.error(error);
            setBusy(submit, false);
          }
        },
      },
      "Submit for approval",
    )
  );

  const { close } = openDialog({
    title: "Submit for approval",
    description: `Are you sure? ${plotter.section.label} goes to the principal (the Admin) for approval, and it is locked until it is reviewed.`,
    body: h(
      "div",
      { class: "space-y-4" },
      flags.length > 0
        ? h(
            "div",
            { class: "space-y-2" },
            h("p", { role: "alert", class: "text-sm font-medium text-danger" }, `Fix ${flags.length === 1 ? "this flag" : `these ${flags.length} flags`} on the schedule first. A schedule with a flag cannot be submitted.`),
            h(
              "ul",
              { class: "space-y-2" },
              flags.map(({ type, message, severity }) =>
                h(
                  "li",
                  { class: `space-y-1 rounded-lg p-3 text-sm ${severity === "red" ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"}` },
                  h("p", { class: "font-medium" }, message),
                  FLAG_FIXES[/** @type {keyof typeof FLAG_FIXES} */ (type)] ? h("p", { class: "text-small" }, `How to fix: ${FLAG_FIXES[/** @type {keyof typeof FLAG_FIXES} */ (type)].text}`) : null,
                ),
              ),
            ),
          )
        : [
            h("p", { class: "rounded-lg bg-success/10 p-3 text-sm text-success" }, "No flags: this schedule is ready to submit."),
            h("div", { class: "space-y-1" }, h("label", { class: "field-label", htmlFor: noteId }, "Note for the Admin (optional)"), note),
          ],
    ),
    footer: [h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, flags.length > 0 ? "Back to the schedule" : "Cancel"), submit],
  });
}
