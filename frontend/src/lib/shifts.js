// @ts-check
/**
 * Sessions and shifts. Sections and schedules have sessions: Junior High AM and PM, Senior High AM, PM
 * and the Mid-Day Session (part-time, renamed Nov 25, 2026). There is no "Whole day" anywhere: a teacher
 * who teaches in both sessions is "AM & PM Sessions" (stored as WHOLE_DAY).
 */
import { formatTime } from "./time.js";

/** @type {Record<string, string>} */
export const SHIFT_LABELS = { AM: "AM Session", PM: "PM Session", PART_TIME: "Mid-Day Session", WHOLE_DAY: "AM & PM Sessions" };

/**
 * The sessions of a section or a schedule (Class Hours), as { value: label } (team decision, Nov 25,
 * 2026): Junior High has an AM and a PM session only; Senior High also has the Mid-Day Session. There is no
 * Whole day for sections and schedules any more.
 * @param {string | null} [level]  "JHS" or "SHS"; both when not known yet
 * @returns {Record<string, string>}
 */
export function sessionChoices(level = null) {
  return level === "JHS" ? { AM: SHIFT_LABELS.AM, PM: SHIFT_LABELS.PM } : { AM: SHIFT_LABELS.AM, PM: SHIFT_LABELS.PM, PART_TIME: SHIFT_LABELS.PART_TIME };
}

/**
 * The shifts a TEACHER can have, as { value: label }. A teacher may also be "AM & PM Sessions" (teaches in the
 * AM and the PM session, Nov 25, 2026). The Chairperson works with Junior High, so no Mid-Day Session.
 * @param {string | null | undefined} role
 * @returns {Record<string, string>}
 */
export function shiftChoices(role) {
  /** @type {Record<string, string>} */
  const all = { AM: SHIFT_LABELS.AM, PM: SHIFT_LABELS.PM, WHOLE_DAY: SHIFT_LABELS.WHOLE_DAY, PART_TIME: SHIFT_LABELS.PART_TIME };
  if (role === "glc") delete all.PART_TIME;
  return all;
}

/**
 * The shift a new record starts with: the AM session.
 * @param {string | null | undefined} [_role]
 */
export function defaultShift(_role) {
  return "AM";
}

/**
 * A teacher's saved shift as options for a select: the role's choices, plus the saved one if it is not
 * among them (an older record stays readable).
 * @param {string | null | undefined} role
 * @param {string | null | undefined} saved
 */
export function shiftOptions(role, saved) {
  const choices = shiftChoices(role);
  const options = Object.entries(choices).map(([value, label]) => ({ value, label }));
  return saved && !choices[saved] ? [...options, { value: saved, label: SHIFT_LABELS[saved] ?? saved }] : options;
}

/**
 * @typedef {{ from: string | null, to: string | null, name: string }} ShiftWindow  the hours a shift may use
 */

/**
 * Why a row from start to end does not fit the shift's hours (Junior High, Nov 22, 2026), in the
 * same words as the server, or null. No window means no limit.
 * @param {ShiftWindow | null | undefined} window
 * @param {string | null} start  "HH:MM"
 * @param {string | null} end
 */
export function shiftHoursProblem(window, start, end) {
  if (!window) return null;
  if (start && window.from && start.slice(0, 5) < window.from) return `The ${window.name} starts at ${formatTime(window.from)}, so a row cannot start at ${formatTime(start.slice(0, 5))}.`;
  if (end && window.to && end.slice(0, 5) > window.to) return `The ${window.name} ends at ${formatTime(window.to)}, so a row cannot end at ${formatTime(end.slice(0, 5))}.`;
  return null;
}

/**
 * "AM session: 6:00 AM – 12:20 PM", "PM session: 12:20 PM – 6:30 PM", or null with no limit.
 * @param {ShiftWindow | null | undefined} window
 */
export function shiftHoursText(window) {
  if (!window || (!window.from && !window.to)) return null;
  const name = window.name.charAt(0).toUpperCase() + window.name.slice(1);
  if (window.from && window.to) return `${name}: ${formatTime(window.from)} – ${formatTime(window.to)}`;
  return window.to ? `${name}: until ${formatTime(window.to)}` : `${name}: from ${formatTime(/** @type {string} */ (window.from))}`;
}
