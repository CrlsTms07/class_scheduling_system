// @ts-check
/**
 * The Schedule Plotter's three steps (team decision, Dec 2, 2026): 1 Assign Section (each section to
 * its classroom), 2 the class times, subjects and teachers, day by day, 3 the timetable, then Submit.
 */
import { h } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";

const STEPS = [
  { title: "Assign Section", text: "Put each section in its classroom." },
  { title: "Set the Schedule", text: "Class times, subjects and teachers." },
  { title: "Timetable", text: "Check it, then submit." },
];

/**
 * The step bar: each step is a link (step 2 once a section is chosen, step 3 once step 2 has nothing
 * to fix).
 * @param {1 | 2 | 3} current
 * @param {number | null} sectionId
 * @param {{ canOpenStep3?: boolean }} [options]
 */
export function plotterSteps(current, sectionId, { canOpenStep3 = false } = {}) {
  const hrefs = ["/plotter", sectionId ? `/plotter/sections/${sectionId}/schedule` : null, sectionId && (canOpenStep3 || current === 3) ? `/plotter/sections/${sectionId}/timetable` : null];
  return h(
    "nav",
    { "aria-label": "Steps", class: "card overflow-hidden" },
    h(
      "ol",
      { class: "grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0" },
      STEPS.map((step, index) => {
        const number = index + 1;
        const isHere = number === current;
        const isDone = number < current;
        const inner = [
          h("span", { class: `grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold ${isHere ? "bg-brand text-white" : isDone ? "bg-success text-white" : "bg-surface-muted text-muted-foreground"}`, "aria-hidden": "true" }, isDone ? icon("check", "size-4") : String(number)),
          h("span", { class: "min-w-0" }, h("span", { class: `block text-sm font-semibold ${isHere ? "text-brand" : ""}` }, `Step ${number}: ${step.title}`), h("span", { class: "block text-small text-muted-foreground" }, step.text)),
        ];
        const href = hrefs[index];
        const style = `flex min-h-16 items-center gap-3 px-4 py-3 ${isHere ? "bg-brand-soft" : ""}`;
        return h("li", null, href ? h("a", { href, class: `${style} hover:bg-surface-muted`, "aria-current": isHere ? "step" : undefined }, inner) : h("span", { class: `${style} opacity-60`, "aria-disabled": "true" }, inner));
      }),
    ),
  );
}
