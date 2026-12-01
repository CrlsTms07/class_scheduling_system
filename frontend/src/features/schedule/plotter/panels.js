// @ts-check
/**
 * The panels around a section's schedule: the status notices, the subject list with Next, the
 * minutes per day and the flags. They only draw; what a tap does is passed in by the page.
 */
import { h } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { DAY_NAMES, FLAG_FIXES, dayTotals, isComplete, ownTimetable, progressPercent, progressText, subjectColor } from "@/lib/schedule.js";

/**
 * @typedef {import("@/lib/schedule.js").Plotter} Plotter
 * @typedef {import("@/lib/schedule.js").Loading} Loading
 */

const NOTICE_STYLES = {
  success: "border-success/40 bg-success/5 text-success",
  danger: "border-danger/40 bg-danger/5 text-danger",
  info: "border-border bg-surface-muted text-foreground",
};

/**
 * A short message in a colored box.
 * @param {"success" | "danger" | "info"} kind
 * @param {import("@/lib/dom.js").Child} message
 */
export function notice(kind, message) {
  return h("div", { role: kind === "danger" ? "alert" : "status", class: `rounded-lg border p-3 text-sm ${NOTICE_STYLES[kind]}` }, message);
}

/**
 * Where the schedule stands: submitted, approved, rejected or reopened, and classes that could not
 * come back after a revise.
 * @param {Plotter} plotter
 * @param {{ removed: string[], reviseButton: () => HTMLElement }} props
 */
export function statusNotices(plotter, { removed, reviseButton }) {
  const review = plotter.last_review;
  const by = review ? ` by ${review.reviewed_by}` : "";
  return [
    plotter.status === "pending" ? notice("success", "Submitted. This schedule is locked while it waits for the Admin.") : null,
    plotter.status === "approved" ? notice("success", `Approved${by}. This schedule is locked.`) : null,
    plotter.status === "rejected"
      ? h("div", { class: "space-y-2" }, notice("danger", `Rejected${review ? `${by}: ${review.remarks}` : "."}`), plotter.can_plot ? reviseButton() : null)
      : null,
    plotter.status === "draft" && review && review.action !== "approve"
      ? notice("danger", `${review.action === "reject" ? "Rejected" : "Reopened"}${by}: ${review.remarks}`)
      : null,
    removed.length
      ? h("div", { role: "alert", class: "rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" }, h("p", { class: "font-medium" }, "These classes could not come back. Please place them again:"), h("ul", { class: "list-disc pl-5" }, removed.map((item) => h("li", null, item))))
      : null,
  ];
}

/**
 * The week at a glance (Nov 21, 2026): each day with the hours of classes placed (Dec 2, 2026),
 * grouped under its bell schedule (Monday – Thursday, Friday), so a different Friday shows.
 * On phones a day opens that day.
 * @param {Plotter} plotter
 * @param {{ day: number, onDay: (day: number) => void }} props
 */
export function weekStrip(plotter, { day: shownDay, onDay }) {
  // Just the hours placed each day (Dec 2, 2026): class times are free, so a day has no one total to reach.
  const totals = dayTotals(ownTimetable(plotter));
  const hours = (/** @type {number} */ minutes) => `${Number((minutes / 60).toFixed(2))} ${minutes === 60 ? "hour" : "hours"}`;
  if (totals.every(({ planned }) => planned === 0)) return null;

  /** @type {{ name: string, days: typeof totals }[]} */
  const groups = [];
  for (const total of totals) {
    const name = total.pattern ?? "No class hours";
    const last = groups.at(-1);
    if (last?.name === name) last.days.push(total);
    else groups.push({ name, days: [total] });
  }

  return h(
    "div",
    { class: "card flex flex-wrap gap-x-4 gap-y-2 p-3", "aria-label": "Hours of classes each day" },
    groups.map((group) =>
      h(
        "div",
        { class: "min-w-0" },
        h("p", { class: "text-small font-medium uppercase tracking-wide text-muted-foreground" }, group.name),
        h("div", { class: "flex flex-wrap gap-1" }, group.days.map(({ day, placed }) =>
          h(
            "button",
            {
              type: "button",
              class: `inline-flex min-h-11 flex-col items-start justify-center rounded-lg border px-2 text-left bg-surface ${shownDay === day ? "max-md:portrait:ring-2 max-md:portrait:ring-brand" : ""}`,
              "aria-label": `${DAY_NAMES[day]}: ${placed} minutes, ${hours(placed)} of classes`,
              onclick: () => onDay(day),
            },
            h("span", { class: "text-small font-semibold" }, DAY_NAMES[day].slice(0, 3)),
            h("span", { class: "text-small" }, `${placed} mins · ${hours(placed)}`),
          ),
        )),
      ),
    ),
  );
}

/**
 * The flags of the schedule, each with how to fix it (design audit, Must fix: plain words and a fix).
 * @param {Plotter} plotter
 * @param {{ onFix?: (loadingId: number) => void }} [actions]  Fix, when the page has a way to fix it
 */
export function flagsPanel(plotter, { onFix } = {}) {
  if (plotter.patterns.length === 0 || plotter.loading.length === 0) return null;
  if (plotter.flags.length === 0) return notice("success", "No flags. This schedule follows the rules so far.");
  const red = plotter.flags.filter(({ severity }) => severity === "red").length;
  return h(
    "details",
    { class: "card" },
    h(
      "summary",
      { class: "flex min-h-11 cursor-pointer items-center gap-2 p-3 text-sm" },
      icon("warning", "size-4 text-warning"),
      h("span", { class: "font-medium" }, `${plotter.flags.length} ${plotter.flags.length === 1 ? "flag" : "flags"} to check`),
      red ? h("span", { class: "badge bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100" }, `${red} urgent`) : null,
    ),
    h("ul", { class: "space-y-2 p-3 pt-0" }, plotter.flags.map((flag) => {
      const fix = FLAG_FIXES[flag.type];
      const loadingId = flag.section_subject_id;
      return h(
        "li",
        { class: `rounded-lg p-2 text-sm ${flag.severity === "red" ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"}` },
        h("p", null, flag.message),
        fix ? h("p", { class: "text-small" }, `How to fix: ${fix.text} `, fix.to ? h("a", { href: fix.to, class: "inline-flex min-h-11 items-center font-medium underline" }, `Open ${fix.label}`) : null) : null,
        onFix && loadingId && plotter.can_edit ? h("button", { type: "button", class: "btn btn-outline mt-1", onclick: () => onFix(loadingId) }, icon("pencil"), "Fix") : null,
      );
    })),
  );
}
