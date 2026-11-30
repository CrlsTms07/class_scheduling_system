// @ts-check
/**
 * The ways to see a section's week. Day cards and the weekly grid are one switch, remembered
 * (design audit, Must fix #4). Phones held upright get day tabs with a list of periods.
 * Every period is a button: tap it to add or edit a class there. Classes can be dragged.
 */
import { h } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { readSetting, saveSetting } from "@/lib/storage.js";
import { ACTIVITY_COLOR, DAY_NAMES, entryAt, hasSubject, homeroomMarker, isActivity, isLocked, slotTimeLabel, subjectColor } from "@/lib/schedule.js";
import { formatTime } from "@/lib/time.js";

/**
 * @typedef {import("@/lib/schedule.js").Plotter} Plotter
 * @typedef {import("@/lib/schedule.js").TimeSlot} TimeSlot
 * @typedef {import("@/lib/schedule.js").DayPattern} DayPattern
 *
 * @typedef {object} ViewProps
 * @property {Plotter} plotter
 * @property {boolean} isColored
 * @property {boolean} canEdit
 * @property {Set<string>} fitting  "slotId:day" places that fit the subject being placed
 * @property {(slot: TimeSlot, day: number, loadingId?: number) => void} onTap  loadingId: a subject to start with (HGP)
 * @property {(slot: TimeSlot, day: number, marker: { start: string, end: string }) => void} [onHomeroom]  "Add HGP" with its teacher
 */

const VIEW_KEY = "plotter-view";

/** @returns {"days" | "grid"} the view the user last chose (day cards at first) */
export function readView() {
  return readSetting(VIEW_KEY) === "grid" ? "grid" : "days";
}

/** @param {"days" | "grid"} view */
export function saveView(view) {
  saveSetting(VIEW_KEY, view);
}

/**
 * One period of one day: the class in it, or "Add class".
 * @param {ViewProps} props
 * @param {TimeSlot} slot
 * @param {number} day
 * @param {{ compact?: boolean }} [options]
 */
function periodCell({ plotter, isColored, canEdit, fitting, onTap, onHomeroom }, slot, day, { compact = false } = {}) {
  if (slot.is_break) {
    return h(
      "div",
      { class: "flex min-h-11 items-center justify-center gap-3 rounded-lg border border-amber-200/70 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100" },
      icon("clock", "size-4 opacity-70"),
      h("span", { class: "font-semibold uppercase tracking-[0.2em]" }, slot.label ?? "Break"),
      compact ? null : h("span", { class: "tabular-nums opacity-80" }, `${slotTimeLabel(slot)} · ${slot.minutes} mins`),
    );
  }

  const entry = entryAt(plotter.entries, day, slot);
  const isTaken = hasSubject(entry);
  const isFit = fitting.has(`${slot.id}:${day}`);

  // Senior High: the usual HGP time of Class Hours shows in its period until HGP is placed
  // (Nov 26, 2026). A tap places it: when the section has HGP, the class form opens with it chosen;
  // otherwise "Add HGP" gives it to the section and places it (its teacher comes in step 3).
  const marker = isFit ? null : homeroomMarker(plotter, slot, day);
  if (marker) {
    const time = slotTimeLabel({ ...slot, start_time: marker.start, end_time: marker.end });
    return h(
      "button",
      {
        type: "button",
        "aria-label": `HGP, usual time ${DAY_NAMES[day]} ${time}: ${marker.loading ? "place Homeroom Guidance here" : "add Homeroom Guidance and place it"}`,
        disabled: !canEdit,
        "data-drop": `${slot.id}:${day}`,
        class: "relative flex min-h-14 w-full flex-col items-start justify-center gap-0.5 rounded-lg border border-dashed border-violet-300 bg-violet-50 px-3 py-2 text-left text-sm text-violet-900 transition hover:border-violet-400 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-100",
        onclick: () => (marker.loading || !onHomeroom ? onTap(slot, day, marker.loading?.id) : onHomeroom(slot, day, marker)),
      },
      h("span", { class: "flex items-center gap-1.5 font-semibold" }, icon("users", "size-4 shrink-0"), "HGP"),
      h("span", { class: "text-small tabular-nums opacity-90" }, time),
      h("span", { class: "flex items-center gap-1 text-small font-medium" }, icon("plus", "size-4 shrink-0"), marker.loading ? "Place HGP" : "Add HGP"),
    );
  }
  const locked = entry ? isLocked(entry) : false;
  const color = isActivity(entry) ? ACTIVITY_COLOR : subjectColor(entry?.section_subject_id ?? null, isColored);
  const label = isTaken ? `${entry?.subject}, ${DAY_NAMES[day]} ${slotTimeLabel(slot)}` : `Add class on ${DAY_NAMES[day]} at ${slotTimeLabel(slot)}`;

  return h(
    "button",
    {
      type: "button",
      "aria-label": label,
      disabled: !canEdit && !isTaken,
      "data-drop": `${slot.id}:${day}`,
      "data-drag": isTaken && canEdit && !locked && entry?.section_subject_id ? `${entry.section_subject_id}:${slot.id}:${day}` : null,
      class: `group relative flex min-h-14 w-full flex-col items-start justify-center rounded-lg border px-3 py-2 text-left text-sm transition ${
        isTaken ? `${color} shadow-sm hover:shadow` : isFit ? "border-2 border-dashed border-brand bg-brand-soft text-brand" : slot.is_async ? "items-center border-dashed border-sky-300 bg-sky-50/60 text-sky-800/80 hover:border-sky-400 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200" : "items-center border-dashed border-border/70 text-muted-foreground/80 hover:border-brand/50 hover:bg-brand-soft hover:text-brand"
      }`,
      onclick: () => onTap(slot, day),
    },
    isTaken
      ? [
          h("span", { class: "flex w-full items-start justify-between gap-2" }, h("span", { class: "font-medium leading-tight" }, entry?.subject ?? ""), locked ? icon("lock", "size-4 shrink-0") : null),
          entry?.teacher ? h("span", { class: "text-small leading-tight opacity-90" }, entry.teacher) : null,
          !compact && entry?.room ? h("span", { class: "text-small leading-tight opacity-80" }, entry.room) : null,
        ]
      : entry
        ? h("span", { class: "flex items-center gap-1 font-medium" }, icon("plus"), "Open slot · Add subject")
        : h("span", { class: "flex items-center gap-1.5 text-small font-medium" }, icon("plus", "size-4"), isFit ? "Place here" : "Add class"),
  );
}

/**
 * Senior High block schedule (Nov 22, 2026): an "F2F" or "Async" badge beside each period's time,
 * so face-to-face blocks and the asynchronous session are told apart. Nothing for Junior High.
 * @param {import("@/lib/schedule.js").TimeSlot} slot
 * @param {ViewProps} props
 */
function slotBadge(slot, props) {
  if (slot.is_break || props.plotter.section.level !== "SHS") return null;
  return slot.is_async
    ? h("span", { class: "badge ml-1 bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100" }, "Async")
    : h("span", { class: "badge ml-1 bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100" }, "F2F");
}

/**
 * The periods of one day, in time order, with the time of each.
 * @param {ViewProps} props
 * @param {number} day
 */
function dayPeriods(props, day) {
  const pattern = props.plotter.patterns.find(({ days }) => days.includes(day));
  if (!pattern) return h("p", { class: "text-sm text-muted-foreground" }, "No schedule for this day yet.");

  return h(
    "ol",
    { class: "space-y-2" },
    pattern.slots.map((slot) =>
      h(
        "li",
        { class: "space-y-1" },
        slot.is_break ? null : h("p", { class: "text-small text-muted-foreground" }, `${slotTimeLabel(slot)} · ${slot.minutes} mins`, slotBadge(slot, props)),
        periodCell(props, slot, day),
      ),
    ),
  );
}

/**
 * Day cards: one card per day, side by side on wide screens.
 * @param {ViewProps} props
 */
export function dayCardsView(props) {
  const days = [...new Set(props.plotter.patterns.flatMap(({ days: patternDays }) => patternDays))].sort();
  return h(
    "div",
    { class: "grid gap-4 md:grid-cols-2 2xl:grid-cols-3" },
    days.map((day) => {
      const count = props.plotter.entries.filter((entry) => entry.day === day && hasSubject(entry)).length;
      return h(
        "section",
        { class: "card space-y-3 p-4", "aria-label": DAY_NAMES[day] },
        h("h3", { class: "flex items-baseline justify-between font-semibold text-brand" }, DAY_NAMES[day], h("span", { class: "text-small font-normal text-muted-foreground" }, `${count} ${count === 1 ? "class" : "classes"}`)),
        dayPeriods(props, day),
      );
    }),
  );
}

/**
 * The weekly grid of one bell schedule: periods down, days across, the time column stays put.
 * @param {ViewProps} props
 * @param {DayPattern} pattern
 */
export function gridView(props, pattern) {
  const classesOn = (/** @type {number} */ day) => props.plotter.entries.filter((entry) => entry.day === day && hasSubject(entry) && pattern.slots.some((slot) => entry.start_time >= slot.start_time && entry.start_time < slot.end_time)).length;
  let period = 0;
  return h(
    "div",
    { class: "overflow-x-auto rounded-2xl border bg-surface shadow-sm" },
    h(
      "table",
      { class: "w-full min-w-[44rem] table-fixed border-separate border-spacing-0 text-sm" },
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          h("th", { scope: "col", class: "sticky left-0 z-10 w-28 border-b bg-surface-muted px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground" }, "Time"),
          pattern.days.map((day) => {
            const count = classesOn(day);
            return h(
              "th",
              { scope: "col", class: "border-b bg-surface-muted px-2 py-3 text-left font-normal" },
              h("span", { class: "block font-semibold text-foreground" }, DAY_NAMES[day]),
              h("span", { class: "block text-xs text-muted-foreground" }, `${count} ${count === 1 ? "class" : "classes"}`),
            );
          }),
        ),
      ),
      h(
        "tbody",
        null,
        pattern.slots.map((slot, index) => {
          if (!slot.is_break) period += 1;
          const edge = index === 0 ? "" : "border-t border-border/60";
          return h(
            "tr",
            null,
            h(
              "th",
              { scope: "row", class: `sticky left-0 z-10 bg-surface px-3 py-2 text-left align-middle font-normal ${edge}` },
              slot.is_break
                ? h("span", { class: "block text-xs tabular-nums text-muted-foreground" }, `${formatTime(slot.start_time)}`)
                : [
                    h("span", { class: "block text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground" }, `Period ${period}`),
                    h("span", { class: "block font-semibold tabular-nums" }, formatTime(slot.start_time)),
                    h("span", { class: "flex flex-wrap items-center gap-1 text-xs tabular-nums text-muted-foreground" }, `to ${formatTime(slot.end_time)}`, h("span", { class: "rounded-full bg-surface-muted px-1.5 py-0.5 font-medium" }, `${slot.minutes}m`), slotBadge(slot, props)),
                  ],
            ),
            slot.is_break
              ? h("td", { colspan: String(pattern.days.length), class: `px-1.5 py-1.5 ${edge}` }, periodCell(props, slot, pattern.days[0]))
              : pattern.days.map((day) => h("td", { class: `px-1.5 py-1.5 align-middle ${edge}` }, periodCell(props, slot, day, { compact: true }))),
          );
        }),
      ),
    ),
  );
}

/**
 * Phones held upright: day tabs, then the periods of that day.
 * @param {ViewProps} props
 * @param {number} day
 * @param {(day: number) => void} onDay
 */
export function phoneDayView(props, day, onDay) {
  const days = [...new Set(props.plotter.patterns.flatMap(({ days: patternDays }) => patternDays))].sort();
  return h(
    "div",
    { class: "space-y-3" },
    h(
      "div",
      { role: "tablist", "aria-label": "Day", class: "grid grid-cols-5 gap-1" },
      days.map((item) =>
        h("button", { type: "button", role: "tab", "aria-selected": String(item === day), class: `btn border px-1 ${item === day ? "border-brand bg-brand text-white" : "bg-surface"}`, onclick: () => onDay(item) }, DAY_NAMES[item].slice(0, 3)),
      ),
    ),
    dayPeriods(props, day),
  );
}
