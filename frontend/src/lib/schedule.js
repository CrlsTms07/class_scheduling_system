// @ts-check
/**
 * Rules and words of the schedule screens: day names, statuses, colors, which period holds what,
 * and which periods a class may go to (UI requirement 6, confirmed Nov 17, 2026).
 */
import { formatTime, minutesBetween, timeRange } from "./time.js";
import { shiftHoursProblem } from "./shifts.js";

/**
 * @typedef {{ id: number, period_no: number | null, label: string | null, start_time: string, end_time: string, minutes: number, is_break: boolean, is_async?: boolean }} TimeSlot
 * @typedef {{ id: number, name: string, days: number[], slots: TimeSlot[] }} DayPattern
 * @typedef {{ sessions: number, minutes: number, async_minutes?: number }} SubjectTarget  the weekly target: Junior High (MATATAG, a guide
 *   only) or Senior High (face-to-face blocks plus asynchronous minutes, checked; Nov 22, 2026)
 * @typedef {{ id: number, subject_id: number, teacher_id: number | null, subject: string, is_priority: boolean, required_minutes: number | null, scheduled_minutes: number, scheduled_async_minutes?: number, teacher: string | null, target?: SubjectTarget | null, days_placed?: number }} Loading
 * @typedef {{ id: number, day: number, start_time: string, end_time: string, status: "draft" | "pending" | "approved" | "rejected", section_subject_id: number | null, activity_id: number | null, subject: string | null, teacher: string | null, room_id: number | null, room: string | null, is_async?: boolean }} ScheduleEntry
 * @typedef {{ key: string, type: string, severity: "red" | "amber", message: string, blocking: boolean, acknowledged: boolean, section_subject_id?: number }} ScheduleFlag
 * @typedef {"not_started" | "draft" | "pending" | "approved" | "rejected"} ScheduleStatus
 * @typedef {object} Plotter
 * @property {{ id: number, name: string, label: string, level: "JHS" | "SHS", grade: number, shift: string, shift_window?: import("./shifts.js").ShiftWindow | null, adviser: string | null, adviser_id?: number | null, home_room_id: number | null }} section
 * @property {ScheduleStatus} status
 * @property {boolean} can_plot
 * @property {boolean} can_edit
 * @property {{ action: "approve" | "reject" | "reopen", remarks: string | null, reviewed_by: string, created_at: string } | null} last_review
 * @property {DayPattern[]} patterns
 * @property {Loading[]} loading
 * @property {ScheduleEntry[]} entries
 * @property {{ id: number, name: string }[]} activities
 * @property {{ grade: number, all: number }} apply_counts
 * @property {{ id: number, label: string }[]} rooms
 * @property {ScheduleFlag[]} flags
 * @typedef {{ slot_id: number, minutes: number, free_days: number[], busy: { day: number, reason: string }[] }} FreePeriod
 */

/** @type {Record<number, string>} */
export const DAY_NAMES = { 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday" };
export const WEEK_DAYS = [1, 2, 3, 4, 5];

/** @type {Record<ScheduleStatus, string>} */
export const STATUS_LABELS = {
  not_started: "Not started",
  draft: "Draft",
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
};

/** @type {Record<ScheduleStatus, string>} */
export const STATUS_COLORS = {
  not_started: "bg-neutral-200 text-neutral-800 dark:bg-neutral-700 dark:text-neutral-100",
  draft: "bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
  pending: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  approved: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
  rejected: "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100",
};

/**
 * "7:00 AM – 7:45 AM".
 * @param {TimeSlot} slot
 */
export function slotTimeLabel(slot) {
  return timeRange(slot.start_time, slot.end_time);
}

/**
 * The entry a day and period holds, if any.
 * @param {ScheduleEntry[]} entries
 * @param {number} day
 * @param {TimeSlot} slot
 * @param {TimeSlot[] | null | undefined} [slots] the day's class hours, when they may overlap
 */
export function entryAt(entries, day, slot, slots = null) {
  // With the day's class hours: the class whose own class hour this is (they may overlap, Dec 2, 2026).
  if (slots) return entries.find((entry) => entry.day === day && slotOwner(slots, entry)?.id === slot.id);
  // A class belongs to the period it starts in: Homeroom may take only its first or last minutes.
  return entries.find((entry) => entry.day === day && entry.start_time >= slot.start_time && entry.start_time < slot.end_time);
}

/**
 * The class hour a class belongs to: the one starting when it starts, or else the one it starts in.
 * @param {TimeSlot[]} slots
 * @param {{ start_time: string }} entry
 * @returns {TimeSlot | undefined}
 */
export function slotOwner(slots, entry) {
  const classHours = slots.filter((slot) => !slot.is_break);
  const start = entry.start_time.slice(0, 5);
  return classHours.find((slot) => slot.start_time.slice(0, 5) === start) ?? classHours.find((slot) => start >= slot.start_time.slice(0, 5) && start < slot.end_time.slice(0, 5));
}

/**
 * The section's own timetable (Dec 2, 2026): class hours of a session may overlap, so a free class hour
 * that overlaps another one (another section's time) is left out; the rest stays as it was.
 * @param {Plotter} plotter
 * @returns {Plotter}
 */
export function ownTimetable(plotter) {
  const placed = plotter.entries.filter((entry) => hasSubject(entry) || entry.activity_id);
  const isShadowed = (/** @type {TimeSlot[]} */ slots, /** @type {TimeSlot} */ slot) => !slot.is_break && slots.some((other) => !other.is_break && other.id !== slot.id && other.start_time < slot.end_time && other.end_time > slot.start_time);
  return {
    ...plotter,
    patterns: plotter.patterns.map((pattern) => ({ ...pattern, slots: pattern.slots.filter((slot) => !isShadowed(pattern.slots, slot) || placed.some((entry) => pattern.days.includes(entry.day) && slotOwner(pattern.slots, entry)?.id === slot.id)) })),
  };
}

/**
 * Flag Ceremony, Catch-up Friday and the like.
 * @param {ScheduleEntry | undefined} entry
 */
export function isActivity(entry) {
  return entry !== undefined && (entry.activity_id ?? null) !== null;
}

/**
 * Whether the period is taken, by a subject or an activity. An open slot (copied from another
 * term) has a time but nothing in it yet.
 * @param {ScheduleEntry | undefined} entry
 */
export function hasSubject(entry) {
  return entry !== undefined && (entry.section_subject_id !== null || isActivity(entry));
}

/**
 * Submitted or approved entries cannot be changed.
 * @param {ScheduleEntry} entry
 */
export function isLocked(entry) {
  return entry.status === "pending" || entry.status === "approved";
}

/**
 * The bell schedule a period belongs to.
 * @param {DayPattern[]} patterns
 * @param {number} slotId
 */
export function patternOfSlot(patterns, slotId) {
  return patterns.find(({ slots }) => slots.some(({ id }) => id === slotId));
}

/**
 * Minutes of a subject not placed yet (0 when complete or over). Subjects have no typed minutes
 * (beneficiary review, Nov 21, 2026), so with no limit there is always room: Infinity. Only
 * Homeroom has a limit (60 a week).
 * @param {Loading} loading
 */
export function minutesLeft(loading) {
  if (loading.required_minutes === null) return Infinity;
  return Math.max(0, loading.required_minutes - loading.scheduled_minutes);
}

/**
 * "160 mins a week on the schedule", or with a limit (Homeroom): "40 of 60 mins · 20 left",
 * "Complete" or "Over by 20 mins".
 * @param {Loading} loading
 */
export function minutesText(loading) {
  if (loading.required_minutes === null) return `${loading.scheduled_minutes} mins a week on the schedule`;
  const left = loading.required_minutes - loading.scheduled_minutes;
  const placed = `${loading.scheduled_minutes} of ${loading.required_minutes} mins`;
  if (left === 0) return `${placed} · Complete`;
  if (left < 0) return `${placed} · Over by ${-left} mins`;
  return `${placed} · ${left} left`;
}

/**
 * Is the subject done for the week? With a target (Junior High, MATATAG): on the schedule on as
 * many days as its sessions, so a shorter Friday period still counts. With a limit (Homeroom):
 * its minutes. Otherwise: on the schedule at least once.
 * @param {Loading} loading
 */
export function isComplete(loading) {
  if (loading.target) return (loading.days_placed ?? 0) >= loading.target.sessions && asyncMinutesLeft(loading) === 0;
  if (loading.required_minutes !== null) return loading.scheduled_minutes >= loading.required_minutes;
  return loading.scheduled_minutes > 0;
}

/**
 * How far along a subject is, 0 to 100, for its progress bar.
 * @param {Loading} loading
 */
export function progressPercent(loading) {
  if (loading.target) {
    // Senior High: the asynchronous session counts as one more step after the face-to-face blocks.
    const steps = loading.target.sessions + (loading.target.async_minutes ? 1 : 0);
    const done = Math.min(loading.days_placed ?? 0, loading.target.sessions) + (loading.target.async_minutes && asyncMinutesLeft(loading) === 0 ? 1 : 0);
    return Math.min(100, Math.round((done / Math.max(1, steps)) * 100));
  }
  if (loading.required_minutes !== null) return Math.min(100, Math.round((loading.scheduled_minutes / Math.max(1, loading.required_minutes)) * 100));
  return loading.scheduled_minutes > 0 ? 100 : 0;
}

/**
 * "3 of 5 days · 135 of 225 mins · 2 more days", "… · Complete", or the minutes when the subject
 * has no target (minutesText). Homeroom over its limit says so.
 * @param {Loading} loading
 */
export function progressText(loading) {
  const target = loading.target;
  if (!target) return minutesText(loading);
  // Senior High: face-to-face blocks on different days, plus the asynchronous minutes (Nov 22, 2026).
  if (target.async_minutes !== undefined) {
    const blocks = Math.min(loading.days_placed ?? 0, target.sessions);
    const asyncPlaced = loading.scheduled_async_minutes ?? 0;
    const parts = [`${blocks} of ${target.sessions} F2F ${target.sessions === 1 ? "block" : "blocks"}`];
    if (target.async_minutes > 0) parts.push(`${asyncPlaced} of ${target.async_minutes} async mins`);
    if (loading.required_minutes !== null && loading.scheduled_minutes > loading.required_minutes) return `${parts.join(" · ")} · Over by ${loading.scheduled_minutes - loading.required_minutes} mins`;
    if (isComplete(loading)) return `${parts.join(" · ")} · Complete`;
    const missing = [];
    if (blocks < target.sessions) missing.push(`${target.sessions - blocks} more F2F ${target.sessions - blocks === 1 ? "block" : "blocks"}`);
    if (asyncMinutesLeft(loading) > 0) missing.push("the async session");
    return `${parts.join(" · ")} · ${missing.join(" and ")}`;
  }
  const days = loading.days_placed ?? 0;
  const base = `${days} of ${target.sessions} ${target.sessions === 1 ? "day" : "days"} · ${loading.scheduled_minutes} of ${target.minutes} mins`;
  if (loading.required_minutes !== null && loading.scheduled_minutes > loading.required_minutes) return `${base} · Over by ${loading.scheduled_minutes - loading.required_minutes} mins`;
  if (days >= target.sessions) return `${base} · Complete`;
  const more = target.sessions - days;
  return `${base} · ${more} more ${more === 1 ? "day" : "days"}`;
}

/**
 * Senior High asynchronous minutes still to place (0 with none needed, or Junior High).
 * @param {Loading} loading
 */
export function asyncMinutesLeft(loading) {
  const need = loading.target?.async_minutes ?? 0;
  return Math.max(0, need - (loading.scheduled_async_minutes ?? 0));
}

/**
 * The subject to place next: the first one not complete, in the list's order (priority first).
 * @param {Loading[]} loading
 */
export function nextSubject(loading) {
  return loading.find((item) => !isComplete(item)) ?? null;
}

/**
 * Minutes of each school day (Mon–Fri): the periods of its bell schedule (breaks left out) and the
 * classes and activities placed on it, for the "week at a glance" strip.
 * @param {Pick<Plotter, "patterns" | "entries">} plotter
 * @returns {{ day: number, pattern: string | null, planned: number, placed: number }[]}
 */
export function dayTotals({ patterns, entries }) {
  return WEEK_DAYS.map((day) => {
    const pattern = patterns.find(({ days }) => days.includes(day)) ?? null;
    const planned = pattern ? pattern.slots.filter(({ is_break: isBreak }) => !isBreak).reduce((sum, { minutes }) => sum + minutes, 0) : 0;
    const placed = entries
      .filter((entry) => entry.day === day && entry.status !== "rejected" && (entry.section_subject_id !== null || entry.activity_id !== null))
      .reduce((sum, entry) => sum + minutesBetween(entry.start_time, entry.end_time), 0);
    return { day, pattern: pattern?.name ?? null, planned, placed };
  });
}

/**
 * The minutes a class takes in a period: all of it, except Homeroom Guidance in a longer period,
 * which takes only its limit (40 Junior High, 60 Senior High) from the start, like the school's
 * class program (HGP in the 6:00 – 8:00 block counts 60 minutes). The bell schedule does not change.
 * @param {Loading | null | undefined} loading
 * @param {TimeSlot} slot
 */
export function classMinutes(loading, slot) {
  return loading && loading.required_minutes !== null ? Math.min(slot.minutes, loading.required_minutes) : slot.minutes;
}

/**
 * When a class ends in a period: "07:00" for Homeroom (60 minutes) in the 6:00 – 8:00 block, the
 * period's own end otherwise.
 * @param {Loading | null | undefined} loading
 * @param {TimeSlot} slot
 */
export function classEnd(loading, slot) {
  const minutes = classMinutes(loading, slot);
  if (minutes === slot.minutes) return slot.end_time.slice(0, 5);
  const start = Number(slot.start_time.slice(0, 2)) * 60 + Number(slot.start_time.slice(3, 5)) + minutes;
  return `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
}

/**
 * The part of a period a class takes: all of it, or (Homeroom Guidance in a longer period) its first
 * or last minutes (Nov 25, 2026: HGP in the second hour of the 6:00 – 8:00 block, like the class
 * program). The same rule as the server's ScheduleService::placeIn.
 * @param {Loading | null | undefined} loading
 * @param {TimeSlot} slot
 * @param {"first" | "last"} hour
 * @returns {{ start: string, end: string }}
 */
export function classPart(loading, slot, hour) {
  const minutes = classMinutes(loading, slot);
  if (minutes === slot.minutes || hour === "first") return { start: slot.start_time.slice(0, 5), end: classEnd(loading, slot) };
  const end = Number(slot.end_time.slice(0, 2)) * 60 + Number(slot.end_time.slice(3, 5));
  const start = end - minutes;
  return { start: `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`, end: slot.end_time.slice(0, 5) };
}

/**
 * Which periods a class of this subject may go to (UI requirement 6): periods that are free for
 * the section, the teacher and the room, and not longer than the subject's minutes still to place.
 * When a class is being changed, its own minutes count as not placed, and its own place is free.
 *
 * @param {{ patterns: DayPattern[], loading: Loading, free: FreePeriod[], editing?: { slotId: number, days: number[], sameSubject: boolean } }} input
 * @returns {{ slot: TimeSlot, pattern: DayPattern, freeDays: number[], busy: { day: number, reason: string }[] }[]}
 */
export function fittingPeriods({ patterns, loading, free, editing }) {
  const ownMinutes = editing?.sameSubject ? (patterns.flatMap(({ slots }) => slots).find(({ id }) => id === editing.slotId)?.minutes ?? 0) : 0;
  const left = minutesLeft(loading) + ownMinutes;
  const byId = new Map(free.map((period) => [period.slot_id, period]));
  const result = [];

  for (const pattern of patterns) {
    for (const slot of pattern.slots) {
      if (slot.is_break) continue;

      const period = byId.get(slot.id);
      const isOwn = editing?.slotId === slot.id;
      const freeDays = [...new Set([...(period?.free_days ?? []), ...(isOwn ? editing.days : [])])].sort();
      const busy = (period?.busy ?? []).filter(({ day }) => !freeDays.includes(day));

      if (freeDays.length === 0) continue;
      // Homeroom fits a longer period while none of it is placed yet: it takes only its minutes from
      // the start (classMinutes; team decision, Nov 22, 2026).
      if (slot.minutes > left && !isOwn && !(loading.required_minutes !== null && left === loading.required_minutes)) continue;

      result.push({ slot, pattern, freeDays, busy });
    }
  }

  return result;
}

/**
 * The days a new class takes by default: JHS keeps a subject across its bell schedule, SHS one day.
 * Days that already have a class stay as they are.
 *
 * @param {Plotter} plotter
 * @param {DayPattern} pattern
 * @param {TimeSlot} slot
 * @param {number} day
 * @param {number[]} freeDays
 */
export function defaultDays(plotter, pattern, slot, day, freeDays) {
  const candidates = plotter.section.level === "JHS" ? pattern.days : [day];
  return candidates.filter((item) => freeDays.includes(item) && (item === day || !hasSubject(entryAt(plotter.entries, item, slot))));
}

/**
 * Which classes a drag moves, and to which days. JHS keeps a subject together across its bell
 * schedule, so moving one class within it moves all of them. Anything else moves one class.
 *
 * @param {{ loadingId: number, slot: TimeSlot, day: number, from: { slot: TimeSlot, day: number } }} drop
 * @param {DayPattern[]} patterns
 * @param {ScheduleEntry[]} entries
 * @param {"JHS" | "SHS"} level
 * @returns {{ from_days: number[], days: number[] } | null}
 */
export function planMove(drop, patterns, entries, level) {
  const { from, slot, day, loadingId } = drop;
  const fromPattern = patternOfSlot(patterns, from.slot.id);
  const isSamePattern = fromPattern?.slots.some(({ id }) => id === slot.id) ?? false;

  if (level === "JHS" && isSamePattern) {
    if (from.slot.id === slot.id) return null;
    const days = (fromPattern?.days ?? []).filter((item) => entryAt(entries, item, from.slot)?.section_subject_id === loadingId);
    return { from_days: days, days };
  }

  return from.slot.id === slot.id && from.day === day ? null : { from_days: [from.day], days: [day] };
}

const SUBJECT_COLORS = [
  "bg-sky-100 text-sky-950 border-sky-300 dark:bg-sky-950 dark:text-sky-100 dark:border-sky-800",
  "bg-amber-100 text-amber-950 border-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-800",
  "bg-emerald-100 text-emerald-950 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-100 dark:border-emerald-800",
  "bg-rose-100 text-rose-950 border-rose-300 dark:bg-rose-950 dark:text-rose-100 dark:border-rose-800",
  "bg-violet-100 text-violet-950 border-violet-300 dark:bg-violet-950 dark:text-violet-100 dark:border-violet-800",
  "bg-teal-100 text-teal-950 border-teal-300 dark:bg-teal-950 dark:text-teal-100 dark:border-teal-800",
  "bg-orange-100 text-orange-950 border-orange-300 dark:bg-orange-950 dark:text-orange-100 dark:border-orange-800",
  "bg-indigo-100 text-indigo-950 border-indigo-300 dark:bg-indigo-950 dark:text-indigo-100 dark:border-indigo-800",
  "bg-lime-100 text-lime-950 border-lime-300 dark:bg-lime-950 dark:text-lime-100 dark:border-lime-800",
  "bg-pink-100 text-pink-950 border-pink-300 dark:bg-pink-950 dark:text-pink-100 dark:border-pink-800",
  "bg-cyan-100 text-cyan-950 border-cyan-300 dark:bg-cyan-950 dark:text-cyan-100 dark:border-cyan-800",
];

export const ACTIVITY_COLOR = "bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600";

/**
 * Each subject of a section keeps one color across the screen. Plain when color coding is off.
 * @param {number | null} sectionSubjectId
 * @param {boolean} [isColored]
 */
export function subjectColor(sectionSubjectId, isColored = true) {
  if (sectionSubjectId === null) return "bg-surface-muted text-muted-foreground border-border";
  if (!isColored) return "bg-surface text-foreground border-neutral-400";
  return SUBJECT_COLORS[sectionSubjectId % SUBJECT_COLORS.length];
}

/** How to fix each kind of flag, and where, when it is not on this page. */
/** @type {Record<string, { text: string, to?: string, label?: string }>} */
export const FLAG_FIXES = {
  minutes_under: { text: "Place this subject in one more free period." },
  no_teacher: { text: "Choose its teacher in step 3 of the Schedule Plotter (Assign Teacher)." },
  homeroom_missing: { text: "Add Homeroom Guidance to this section and place it (tap HGP on the schedule)." },
  minutes_over: { text: "Remove a period of this subject: Homeroom Guidance is at most 40 minutes a week in Junior High and 60 in Senior High." },
  shs_blocks: { text: "In step 2, add the missing face-to-face block or asynchronous class with Add Schedule, or delete the extra one, so the subject has its weekly minutes." },
  no_adviser: { text: "Choose an adviser for this section.", to: "/sections", label: "Sections" },
  open_slots: { text: "Choose a subject for each open slot, or clear the slot." },
  no_room: { text: "Give the section its home room; its classes take it.", to: "/sections", label: "Sections" },
  overlaps_break: { text: "Move the class out of the break, to a period of the schedule." },
  outside_shift: { text: "Move the class to a period inside the section's shift." },
  teacher_shift: { text: "Move the class inside the teacher's shift, or choose another teacher." },
  teacher_day_hours: { text: "Move one of the teacher's classes on that day to another day, or give it to another teacher." },
  teacher_overloaded: { text: "Give one of the teacher's subjects to someone else in step 3 of the Schedule Plotter. An advisory counts as 1 load.", to: "/teachers", label: "Teachers" },
};

/**
 * Why a time typed in Add Schedule cannot be used, said while choosing it (Dec 2, 2026), or null:
 * the end before the start, outside the section's session, a time the section already uses that day, or
 * a time on the day's BREAK (the server refuses those too). Other sections' class hours may overlap.
 * @param {Plotter} plotter
 * @param {{ days: number[], start: string | null, end: string | null, kind: "session" | "break" | "async" }} input
 * @returns {string | null}
 */
export function addTimeProblem(plotter, { days, start, end, kind }) {
  if (!start || !end) return null;
  if (start === end) return `The start and end time are the same (${formatTime(start)}). Choose an end time after ${formatTime(start)}.`;
  if (minutesBetween(start, end) < 0) {
    // Often only AM or PM was left as it was, like 10:20 AM to 12:20 AM.
    const hour = Number(end.slice(0, 2));
    const flipped = `${String(hour < 12 ? hour + 12 : hour - 12).padStart(2, "0")}${end.slice(2)}`;
    const hint = minutesBetween(start, flipped) > 0 && minutesBetween(start, flipped) <= 360 ? ` Did you mean ${formatTime(flipped)}? Tap ${hour < 12 ? "PM" : "AM"} under End Time.` : "";
    return `The end time (${formatTime(end)}) is before the start time (${formatTime(start)}).${hint}`;
  }
  const outside = shiftHoursProblem(plotter.section.shift_window, start, end);
  if (outside) return outside;
  const overlaps = (/** @type {{ start_time: string, end_time: string }} */ item) => item.start_time.slice(0, 5) < end && item.end_time.slice(0, 5) > start;
  for (const day of days) {
    const taken = plotter.entries.find((entry) => entry.day === day && (hasSubject(entry) || entry.activity_id) && overlaps(entry));
    if (taken) return `${DAY_NAMES[day]} already has ${taken.subject ?? "a class"} at ${timeRange(taken.start_time, taken.end_time)}. Choose another time.`;
    // Other sections' class hours may overlap; the day's BREAK may not, and the same time must be the same kind.
    const pattern = plotter.patterns.find((item) => item.days.includes(day));
    for (const slot of pattern?.slots ?? []) {
      if (!overlaps(slot)) continue;
      const isSame = slot.start_time.slice(0, 5) === start && slot.end_time.slice(0, 5) === end;
      if (slot.is_break) return isSame && kind === "break" ? `${DAY_NAMES[day]} already has a BREAK at ${timeRange(slot.start_time, slot.end_time)}.` : `${DAY_NAMES[day]} has a BREAK at ${timeRange(slot.start_time, slot.end_time)}. Choose a time around it.`;
      if (isSame && (kind === "break" || !!slot.is_async !== (kind === "async"))) return `${timeRange(slot.start_time, slot.end_time)} on ${DAY_NAMES[day]} is ${slot.is_async ? "the asynchronous session" : "a class hour"}. Choose another time.`;
    }
  }
  return null;
}
