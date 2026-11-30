// @ts-check
/**
 * The Schedule Plotter's three steps (team decision, Nov 29, 2026): 1 Assign Section, 2 Assign
 * Subject & Time Slots, 3 Assign Teacher. Here: the step bar at the top, the class hours of step 2
 * (the Class Hours page was removed: its preset and HGP time are set here) and the teachers of step 3.
 */
import { h } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { toast } from "@/components/toast.js";
import { teacherHint } from "@/api/teacher-loading.js";
import { quickAddTeacher } from "@/api/schedule.js";
import { DAY_NAMES, progressText } from "@/lib/schedule.js";
import { SHIFT_LABELS } from "@/lib/shifts.js";
import { timeRange } from "@/lib/time.js";
import { openClassHoursPreset, openHomeroomTimes, sessionPatterns } from "./class-hours.js";

/**
 * @typedef {import("@/lib/schedule.js").Plotter} Plotter
 * @typedef {import("@/lib/schedule.js").Loading} Loading
 */

const STEPS = [
  { title: "Assign Section", text: "Choose the section." },
  { title: "Assign Subject & Time Slots", text: "Place its subjects." },
  { title: "Assign Teacher", text: "Give each subject its teacher." },
];

/**
 * The step bar: each step is a link (step 2 once a section is chosen, step 3 once step 2 has nothing
 * to fix; Dec 1, 2026).
 * @param {1 | 2 | 3} current
 * @param {number | null} sectionId
 * @param {{ canOpenStep3?: boolean }} [options]
 */
export function plotterSteps(current, sectionId, { canOpenStep3 = false } = {}) {
  const hrefs = ["/plotter", sectionId ? `/plotter/sections/${sectionId}/subjects` : null, sectionId && (canOpenStep3 || current === 3) ? `/plotter/sections/${sectionId}/teachers` : null];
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

/**
 * Step 2's class hours: the periods of the section's session (a preset makes or changes them) and,
 * in Senior High, the usual HGP time. With none yet, the way to make them.
 * @param {{ plotter: Plotter, schoolYearId: number, onAddByTime: () => void }} props
 */
export function classHoursBar({ plotter, schoolYearId, onAddByTime }) {
  const { section, patterns } = plotter;
  const session = `${section.level === "SHS" ? "Senior High" : "Junior High"} · ${SHIFT_LABELS[/** @type {keyof typeof SHIFT_LABELS} */ (section.shift)] ?? section.shift}`;
  const canEdit = plotter.can_edit;

  /** Opens a form on the full schedule (session hours, HGP time...), making the first one if needed. */
  const withPattern = (/** @type {number | null} */ patternId, /** @type {(pattern: any) => void} */ open) => async () => {
    try {
      const all = await sessionPatterns(schoolYearId, section.level, section.shift, { create: true });
      const pattern = all.find((/** @type {any} */ item) => item.id === patternId) ?? all[0];
      if (pattern) open(pattern);
    } catch (error) {
      toast.error(error);
    }
  };

  if (patterns.length === 0) {
    return h(
      "section",
      { class: "card space-y-3 p-4", "aria-label": "Class hours" },
      h("h2", { class: "flex items-center gap-2 font-semibold text-accent" }, icon("clock", "size-5"), "Class hours"),
      h("p", { class: "text-sm" }, `${session} has no periods yet. Make them with a preset (the periods and the BREAK by themselves), or add the first class by typing its time.`),
      canEdit
        ? h("div", { class: "flex flex-wrap gap-2" },
            h("button", { type: "button", class: "btn btn-primary", onclick: withPattern(null, openClassHoursPreset) }, icon("table"), "Use a preset"),
            h("button", { type: "button", class: "btn btn-outline", onclick: onAddByTime }, icon("plus"), "Add a class by time"))
        : null,
    );
  }

  return h(
    "details",
    { class: "card group" },
    h(
      "summary",
      { class: "flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 [&::-webkit-details-marker]:hidden" },
      h("span", { class: "flex items-center gap-2 text-sm font-semibold" }, icon("clock", "size-4 text-accent"), `Class hours · ${session}`),
      h("span", { class: "flex items-center gap-1 text-small text-muted-foreground" }, "Change", icon("chevron-down", "size-4 transition group-open:rotate-180")),
    ),
    canEdit
      ? h("div", { class: "flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3" },
          h("p", { class: "text-sm" }, "HGP has a fixed day and time for each grade."),
          h("button", { type: "button", class: "btn btn-outline", onclick: () => openHomeroomTimes({ schoolYearId, level: section.level }) }, icon("users"), "Set HGP time"))
      : null,
    h(
      "ul",
      { class: "divide-y border-t" },
      patterns.map((pattern) => {
        const periods = pattern.slots.filter((slot) => !slot.is_break);
        const first = pattern.slots[0];
        const last = pattern.slots[pattern.slots.length - 1];
        const hgp = pattern.homeroom;
        return h(
          "li",
          { class: "flex flex-wrap items-center justify-between gap-3 px-4 py-3" },
          h(
            "div",
            { class: "min-w-0 text-sm" },
            h("p", { class: "font-medium" }, pattern.name),
            h("p", { class: "text-small text-muted-foreground" }, first && last ? `${periods.length} periods · ${timeRange(first.start_time, last.end_time)}` : "No periods yet"),
            hgp ? h("p", { class: "text-small" }, `HGP: ${DAY_NAMES[hgp.day]} · ${timeRange(hgp.start_time, hgp.end_time)}`) : null,
          ),
          canEdit
            ? h("div", { class: "flex flex-wrap gap-2" },
                h("button", { type: "button", class: "btn btn-outline", onclick: withPattern(pattern.id, openClassHoursPreset) }, icon("table"), "Use a preset"))
            : null,
        );
      }),
    ),
  );
}

/**
 * Step 3: each subject on the schedule with its teacher, chosen here. A teacher who would clash is
 * refused by the server and its reason shows under the subject.
 * @param {{ plotter: Plotter, teachers: import("@/api/teacher-loading.js").LoadingTeacher[] | null, errors: Record<number, string>, onAssign: (subject: Loading, teacherId: number) => void }} props
 */
export function teacherPanel({ plotter, teachers, errors, onAssign }) {
  const placed = plotter.loading.filter((item) => item.scheduled_minutes > 0);
  const missing = placed.filter((item) => !item.teacher_id).length;
  return h(
    "section",
    { class: "card space-y-3 p-4", "aria-label": "Assign teachers" },
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "font-semibold text-accent" }, "Assign teachers"),
      h("p", { class: `text-small ${missing ? "text-warning" : "text-success"}` }, missing ? `${missing} of ${placed.length} subjects still need a teacher` : `All ${placed.length} subjects have a teacher`),
    ),
    placed.length === 0
      ? h("p", { class: "text-sm text-muted-foreground" }, "No subject is on the schedule yet. Place the subjects in step 2 first.")
      : h(
          "ul",
          { class: "grid gap-3 lg:grid-cols-2" },
          placed.map((subject) => {
            /** @type {{ value: number, label: string, hint?: string, disabled?: boolean }[]} */
            const options = (teachers ?? []).map((teacher) => {
              const isFull = teacher.assigned >= teacher.limit && teacher.id !== subject.teacher_id;
              return { value: teacher.id, label: teacher.name, hint: teacherHint(teacher, isFull), disabled: isFull };
            });
            if (subject.teacher_id && !options.some(({ value }) => value === subject.teacher_id)) options.unshift({ value: subject.teacher_id, label: subject.teacher ?? "" });
            const select = searchableSelect({
              label: subject.subject,
              placeholder: teachers ? "Choose the teacher" : "Loading the teachers...",
              value: subject.teacher_id ?? null,
              disabled: !plotter.can_edit,
              options,
              help: progressText(subject),
              onChange: (value) => onAssign(subject, Number(value)),
              create: plotter.can_edit
                ? {
                    label: (typed) => `Add new teacher "${typed}"`,
                    run: async (typed) => {
                      const parts = typed.trim().split(/\s+/);
                      if (parts.length < 2) {
                        toast.error("Type the first and last name of the new teacher.");
                        return;
                      }
                      try {
                        const teacher = await quickAddTeacher({ first_name: parts.slice(0, -1).join(" "), last_name: parts[parts.length - 1] });
                        toast.success(`${teacher.name} was added. Complete their record later on the Teachers page.`);
                        onAssign(subject, teacher.id);
                      } catch (error) {
                        toast.error(error);
                      }
                    },
                  }
                : undefined,
            });
            return h(
              "li",
              { class: `space-y-1 rounded-lg border p-3 ${subject.teacher_id ? "" : "border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30"}` },
              select,
              errors[subject.id] ? h("p", { class: "field-error", role: "alert" }, errors[subject.id]) : null,
            );
          }),
        ),
  );
}
