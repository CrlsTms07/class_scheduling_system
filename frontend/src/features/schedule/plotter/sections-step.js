// @ts-check
/**
 * Schedule Plotter, step 1: Assign Section (team decision, Nov 29, 2026). Every section of the term,
 * Junior High and Senior High by grade, each with "Add schedule" (or "Continue") that goes straight
 * to step 2. Copying another term's schedule starts here too.
 */
import { h, replace } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { errorMessage } from "@/api/client.js";
import { getSections } from "@/api/schedule.js";
import { watch } from "@/state/cache.js";
import { termState, termWord } from "@/state/term.js";
import { STATUS_COLORS, STATUS_LABELS } from "@/lib/schedule.js";
import { sectionsByGrade } from "@/lib/schedule-map.js";
import { openCopyDialog } from "./copy-dialog.js";
import { plotterSteps } from "./steps.js";

/** @typedef {import("@/lib/schedule-map.js").SectionSummary} SectionSummary */

const LEVELS = /** @type {const} */ ([["JHS", "Junior High"], ["SHS", "Senior High"]]);

/** @type {import("@/router.js").RenderPage} */
export async function render(container, { navigate }) {
  const term = termState.term;
  if (!term) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "The Admin starts a school year on the School Years page." })));
    return;
  }
  const otherTerms = termState.terms.filter((other) => other.school_year.id === term.school_year.id && other.id !== term.id);
  const ui = { level: /** @type {"JHS" | "SHS" | null} */ (null), search: "" };
  /** @type {SectionSummary[]} */
  let sections = [];

  const content = h("div", { class: "space-y-4" }, skeletonList(4));
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Section or adviser", "aria-label": "Search sections", oninput: () => { ui.search = searchInput.value; draw(); } }));

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({
        icon: "calendar-plus",
        title: "Schedule Plotter",
        description: `Make a section's schedule in three steps. ${term.name}, S.Y. ${term.school_year.name}.`,
        crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Schedule Plotter" }],
        actions: otherTerms.length ? h("button", { type: "button", class: "btn btn-outline", onclick: () => openCopyDialog({ term, otherTerms, sections }) }, icon("copy"), `Copy from another ${termWord(term)}`) : null,
      }),
      plotterSteps(1, null),
      content,
    ),
  );

  /** @param {SectionSummary} section */
  const row = (section) => {
    const isStarted = section.status !== "not_started";
    return h(
      "li",
      { class: "flex flex-wrap items-center justify-between gap-3 px-4 py-3" },
      h(
        "div",
        { class: "min-w-0" },
        h("p", { class: "flex flex-wrap items-center gap-2" }, h("span", { class: "font-semibold" }, `G${section.grade} – ${section.name}`), h("span", { class: `badge ${STATUS_COLORS[section.status]}` }, STATUS_LABELS[section.status])),
        h("p", { class: "text-small text-muted-foreground" }, `Adviser: ${section.adviser ?? "None yet"}`),
      ),
      h(
        "button",
        { type: "button", class: `btn ${isStarted ? "btn-outline" : "btn-primary"}`, "aria-label": `${isStarted ? "Continue" : "Add schedule"}: Grade ${section.grade} – ${section.name}`, onclick: () => navigate(`/plotter/sections/${section.id}/subjects`) },
        icon(isStarted ? "arrow-right" : "plus"),
        isStarted ? "Continue" : "Add schedule",
      ),
    );
  };

  const draw = () => {
    const words = ui.search.trim().toLowerCase();
    const shown = sections.filter((section) => (!ui.level || section.level === ui.level) && (!words || `grade ${section.grade} g${section.grade} ${section.name} ${section.adviser ?? ""}`.toLowerCase().includes(words)));
    replace(
      content,
      h(
        "div",
        { class: "card flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between" },
        h("div", { class: "relative sm:w-96" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), searchInput),
        h("div", { role: "group", "aria-label": "Department", class: "flex flex-wrap gap-2" }, [[null, "All"], ...LEVELS].map(([value, label]) => h("button", { type: "button", "aria-pressed": String(ui.level === value), class: `btn border ${ui.level === value ? "border-brand bg-brand text-white" : "bg-surface"}`, onclick: () => { ui.level = /** @type {any} */ (value); draw(); } }, label))),
      ),
      sections.length === 0
        ? emptyState({ title: "No sections yet", text: "Add the sections on the Sections page first, then come back to make their schedules.", action: h("a", { href: "/sections", class: "btn btn-primary" }, icon("plus"), "Open Sections") })
        : shown.length === 0
          ? noMatches({ noun: "section", search: ui.search, onClear: () => { Object.assign(ui, { search: "", level: null }); searchInput.value = ""; draw(); } })
          : LEVELS.filter(([level]) => shown.some((section) => section.level === level)).map(([level, label]) =>
              h(
                "section",
                { class: "space-y-3", "aria-label": label },
                h("h2", { class: "text-lg font-semibold text-accent" }, label),
                sectionsByGrade(shown.filter((section) => section.level === level)).map((group) =>
                  h("div", { class: "card overflow-hidden" }, h("h3", { class: "border-b bg-surface-muted px-4 py-2 text-sm font-semibold" }, `Grade ${group.grade}`), h("ul", { class: "divide-y" }, group.sections.map(row))),
                ),
              ),
            ),
    );
  };

  const load = async () => {
    try {
      sections = await getSections(term.id);
      draw();
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };
  const stop = watch(["terms", term.id], load);
  await load();
  return stop;
}
