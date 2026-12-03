// @ts-check
/**
 * The setup steps in their one order (team decision, Dec 3, 2026): 1 Teachers, 2 Subjects, 3 Sections,
 * 4 Rooms & Buildings, then the Schedule Plotter. A step's Add button waits until the steps before it
 * have records, and the page says which step to do first, so nothing is made out of order.
 */
import { h } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { getRecords } from "@/api/records.js";
import { termState } from "@/state/term.js";

const STEPS = /** @type {const} */ ([
  { key: "teachers", label: "Teachers", href: "/teachers", what: "the teachers" },
  { key: "subjects", label: "Subjects", href: "/subjects", what: "the subjects" },
  { key: "sections", label: "Sections", href: "/sections", what: "the sections" },
  { key: "buildings", label: "Rooms & Buildings", href: "/buildings", what: "the buildings and rooms" },
]);

/**
 * The first earlier step with no records, or null.
 * @param {Record<string, number>} counts
 * @param {(typeof STEPS)[number]["key"]} step
 */
export function missingStep(counts, step) {
  const index = STEPS.findIndex(({ key }) => key === step);
  return STEPS.slice(0, index).find(({ key }) => (counts[key] ?? 0) === 0) ?? null;
}

/**
 * Whether this setup step may add records yet, and the notice that says which step comes first.
 * @param {(typeof STEPS)[number]["key"]} step
 * @returns {Promise<{ ready: boolean, notice: HTMLElement | null }>}
 */
export async function setupGate(step) {
  const term = termState.term;
  if (!term || step === "teachers") return { ready: true, notice: null };
  const [teachers, subjects, sections] = await Promise.all([
    getRecords(`/terms/${term.id}/teachers`),
    step === "subjects" ? [] : getRecords(`/school-years/${term.school_year.id}/subjects`),
    step === "buildings" ? getRecords(`/school-years/${term.school_year.id}/sections`) : [],
  ]);
  const missing = missingStep({ teachers: teachers.length, subjects: subjects.length, sections: sections.length }, step);
  if (!missing) return { ready: true, notice: null };
  const number = STEPS.indexOf(missing) + 1;
  return {
    ready: false,
    notice: h(
      "div",
      { role: "status", class: "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" },
      h("p", null, h("span", { class: "font-semibold" }, `Do step ${number} first: ${missing.label}. `), `Add ${missing.what} there, then come back. The steps go in order: Teachers, Subjects, Sections, then Rooms & Buildings.`),
      h("a", { href: missing.href, class: "btn btn-outline" }, icon("arrow-right"), `Open ${missing.label}`),
    ),
  };
}
