// @ts-check
/**
 * A section's timetable, made from the class times of step 2 (team decision, Dec 2, 2026), in two modes:
 * - "view" (Schedule, /schedule/sections/:id): to look at, with the Class Program downloads;
 * - "timetable" (Schedule Plotter step 3): the same week with no errors left, and Submit for approval,
 *   which asks first.
 * Day cards or the weekly grid, remembered; phones held upright get day tabs. A tap on a class shows it.
 */
import { h, replace } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { openDialog, setBusy } from "@/components/dialog.js";
import { skeletonPage } from "@/components/loading.js";
import { toast } from "@/components/toast.js";
import { api, downloadFile } from "@/api/client.js";
import { getPlotter, plotterKey, reviseSchedule } from "@/api/schedule.js";
import { watch } from "@/state/cache.js";
import { isColorCoding, session } from "@/state/session.js";
import { termState } from "@/state/term.js";
import { DAY_NAMES, STATUS_COLORS, STATUS_LABELS, entryAt, hasSubject, ownTimetable, slotTimeLabel } from "@/lib/schedule.js";
import { stepTwoProblems } from "./day-step.js";
import { openSubmitDialog } from "./submit-dialog.js";
import { plotterSteps } from "./steps.js";
import { dayCardsView, gridView, phoneDayView, readView, saveView } from "./schedule-views.js";
import { flagsPanel, statusNotices, weekStrip } from "./panels.js";

/** @typedef {import("@/lib/schedule.js").Plotter} Plotter */
/** @typedef {import("@/lib/schedule.js").TimeSlot} TimeSlot */

const CRUMB = "inline-flex min-h-11 min-w-11 items-center justify-center px-1 hover:text-brand";

/** @type {import("@/router.js").RenderPage} */
export const render = (container, context) => renderTimetable(container, context, "view");
/** @type {import("@/router.js").RenderPage} */
export const renderStepThree = (container, context) => renderTimetable(container, context, "timetable");

/**
 * @param {HTMLElement} container
 * @param {Parameters<import("@/router.js").RenderPage>[1]} context
 * @param {"view" | "timetable"} mode
 */
async function renderTimetable(container, { params, navigate }, mode) {
  const sectionId = Number(params.sectionId);
  const term = termState.term;
  if (!term) {
    container.append(h("p", { class: "p-6 text-sm" }, "There is no school year yet. The Admin starts one on the School Years page."));
    return;
  }
  const termId = term.id;
  replace(container, skeletonPage());

  /** @type {Plotter} */
  let plotter;
  try {
    plotter = await getPlotter(termId, sectionId);
  } catch {
    replace(container, h("div", { class: "space-y-3 p-4 sm:p-6" }, h("a", { href: mode === "view" ? "/schedule" : "/plotter", class: "btn btn-quiet px-0" }, icon("arrow-left"), "All sections"), h("p", { role: "alert", class: "text-danger" }, "This section is not available in the term selected at the top.")));
    return;
  }
  // Step 3 waits until step 2 has no errors.
  if (mode === "timetable" && stepTwoProblems(plotter).length > 0 && plotter.status === "draft") {
    toast.error(`Fix step 2 first: ${stepTwoProblems(plotter)[0]}`);
    navigate(`/plotter/sections/${sectionId}/schedule`);
    return;
  }

  /** @type {{ view: "days" | "grid", day: number, patternId: number | null, removed: string[] }} */
  const ui = { view: readView(), day: 1, patternId: null, removed: [] };

  /** A tap on a class: what, with whom and where. @param {TimeSlot} slot @param {number} day */
  const showClass = (slot, day) => {
    const entry = entryAt(plotter.entries, day, slot, plotter.patterns.find(({ days }) => days.includes(day))?.slots);
    if (!entry || !hasSubject(entry)) return;
    const row = (/** @type {string} */ label, /** @type {string} */ value) => h("div", { class: "flex justify-between gap-3 py-2" }, h("dt", { class: "text-muted-foreground" }, label), h("dd", { class: "text-right font-medium" }, value));
    const { close } = openDialog({
      title: entry.subject ?? "Class",
      description: `${plotter.section.label} · ${DAY_NAMES[day]}, ${slotTimeLabel({ ...slot, start_time: entry.start_time, end_time: entry.end_time })}`,
      body: h("dl", { class: "divide-y text-sm" }, row("Teacher", entry.teacher ?? "Not chosen yet"), row("Room", entry.room ?? "No room (asynchronous)"), row("Status", STATUS_LABELS[entry.status] ?? entry.status)),
      footer: h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, "Close"),
    });
  };

  const taskButton = (/** @type {string} */ label, /** @type {Parameters<typeof icon>[0]} */ iconName, /** @type {string} */ className, /** @type {() => Promise<void>} */ run) => {
    const button = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: `btn ${className}`, onclick: async () => {
      setBusy(button, true, "Working...");
      try {
        await run();
      } catch (error) {
        toast.error(error);
      }
      if (button.isConnected) setBusy(button, false);
    } }, icon(iconName), label));
    return button;
  };
  const downloadButton = (/** @type {string} */ extension) => taskButton(extension.toUpperCase(), "download", "btn-quiet px-3", async () => {
    const name = await downloadFile(`/terms/${termId}/sections/${sectionId}/class-program.${extension}`);
    toast.success(`${name} was downloaded.`);
  });
  const reviseButton = () => taskButton("Revise this schedule", "pencil", "btn-primary", async () => {
    ui.removed = await reviseSchedule(termId, sectionId);
    toast.success("The schedule is open for changes again, in the Schedule Plotter.");
  });

  async function toggleColors() {
    const isOn = !isColorCoding();
    try {
      const { data } = /** @type {{ data: any }} */ (await api("/me/preferences", { method: "PUT", body: { color_coding: isOn } }));
      session.user = data;
      draw();
    } catch (error) {
      toast.error(error);
    }
  }

  const draw = () => {
    const { section, status } = plotter;
    const own = ownTimetable(plotter);
    const { patterns } = own;
    const isColored = isColorCoding();
    const viewProps = { plotter: own, isColored, canEdit: false, fitting: new Set(), onTap: showClass };
    const pattern = patterns.find(({ id }) => id === ui.patternId) ?? patterns[0];
    const tab = (/** @type {boolean} */ isOn, /** @type {string} */ label, /** @type {() => void} */ onClick, extra = "") => h("button", { type: "button", role: "tab", "aria-selected": String(isOn), class: `btn ${extra} ${isOn ? "bg-brand text-white" : "bg-surface"}`, onclick: onClick }, label);
    const views = /** @type {const} */ ([["days", "Day cards"], ["grid", "Weekly grid"]]);
    const crumbs = mode === "view" ? [["/schedule", "Schedule"]] : [["/plotter", "Schedule Plotter"]];
    const canSubmit = mode === "timetable" && plotter.can_edit && status === "draft" && plotter.entries.some(hasSubject);

    replace(
      container,
      h(
        "div",
        { class: "space-y-4 p-4 sm:p-6" },
        h("nav", { "aria-label": "Breadcrumb", class: "flex flex-wrap items-center gap-1 text-sm text-muted-foreground" }, h("a", { href: "/dashboard", class: CRUMB }, "Home"), crumbs.map(([href, label]) => [" · ", h("a", { href, class: CRUMB }, label)]), " · ", h("span", { class: "text-brand", "aria-current": "page" }, section.label)),
        mode === "timetable" ? plotterSteps(3, sectionId) : null,
        h(
          "div",
          { class: "card overflow-hidden" },
          h(
            "div",
            { class: "flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between" },
            h("div", { class: "flex min-w-0 items-start gap-3" },
              h("div", { class: "flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white" }, icon("table", "size-5")),
              h("div", { class: "min-w-0" },
                h("div", { class: "flex flex-wrap items-center gap-2" }, h("h1", { class: "text-xl font-semibold text-brand" }, section.label), h("span", { class: `badge ${STATUS_COLORS[status]}` }, STATUS_LABELS[status])),
                h("p", { class: "text-sm text-muted-foreground" }, `Adviser: ${section.adviser ?? "None yet"} · ${section.level === "SHS" ? "Senior High" : "Junior High"} · ${term.name}, S.Y. ${term.school_year.name}`),
              ),
            ),
            h("div", { class: "flex flex-wrap gap-2" },
              plotter.can_edit && (status === "draft" || status === "not_started") ? h("a", { href: `/plotter/sections/${sectionId}/schedule`, class: "btn btn-outline" }, icon("pencil"), mode === "timetable" ? "Back to step 2" : "Edit in Schedule Plotter") : null,
              canSubmit ? h("button", { type: "button", class: "btn btn-primary", onclick: () => openSubmitDialog({ plotter, termId }) }, icon("send"), "Submit for approval") : null,
            ),
          ),
          h("div", { class: "flex flex-wrap items-center gap-1 border-t bg-surface-muted px-4 py-1" }, h("span", { class: "mr-2 text-small font-medium uppercase tracking-wide text-muted-foreground" }, "Class Program"), ["pdf", "csv"].map(downloadButton)),
        ),
        statusNotices(plotter, { removed: ui.removed, reviseButton }),
        mode === "view" ? flagsPanel(plotter, {}) : null,
        patterns.length === 0 || plotter.entries.length === 0
          ? h("div", { class: "card space-y-2 p-4 text-sm" }, h("p", null, "This section has no schedule yet."), plotter.can_plot ? h("a", { href: `/plotter/sections/${sectionId}/schedule`, class: "btn btn-primary" }, icon("calendar-plus"), "Make it in the Schedule Plotter") : null)
          : h(
              "div",
              { class: "space-y-3" },
              weekStrip(plotter, { day: ui.day, onDay: (day) => { ui.day = day; draw(); } }),
              h("div", { class: "flex flex-wrap items-center justify-between gap-2" },
                h("div", { role: "tablist", "aria-label": "View", class: "grid w-full grid-cols-2 overflow-hidden rounded-lg border sm:w-80 max-md:portrait:hidden" }, views.map(([value, label]) => tab(ui.view === value, label, () => { ui.view = value; saveView(value); draw(); }, "rounded-none"))),
                h("button", { type: "button", class: "btn btn-quiet", "aria-pressed": String(isColored), onclick: toggleColors }, icon("table"), isColored ? "Colors: on" : "Colors: off"),
              ),
              h("div", { class: "max-md:portrait:hidden" },
                ui.view === "days"
                  ? dayCardsView(viewProps)
                  : h("div", { class: "space-y-3" }, patterns.length > 1 ? h("div", { role: "tablist", "aria-label": "Schedule", class: "flex flex-wrap gap-2" }, patterns.map((item) => tab(item.id === pattern.id, item.name, () => { ui.patternId = item.id; draw(); }, `border ${item.id === pattern.id ? "border-brand" : ""}`))) : null, gridView(viewProps, pattern)),
              ),
              h("div", { class: "hidden max-md:portrait:block" }, phoneDayView(viewProps, ui.day, (day) => { ui.day = day; draw(); })),
            ),
      ),
    );
  };

  const stop = watch(plotterKey(termId, sectionId), async () => {
    try {
      plotter = await getPlotter(termId, sectionId);
      draw();
    } catch (error) {
      toast.error(error);
    }
  });
  draw();
  return stop;
}
