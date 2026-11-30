// @ts-check
/**
 * The rules of a school year and its terms, checked while the dates are chosen (not only on Save),
 * the same as the API (SaveSchoolYearRequest). Pure functions, so they are easy to test.
 *
 * - The name is made from the first day: a year starting in 2026 is "2026-2027" (never typed).
 * - A school year is at most one year long, must not overlap another school year, and must be long
 *   enough for its terms.
 * - Terms lie inside the school year, one after another, each 68 to 70 school days long
 *   (Monday to Friday, team decision, Nov 25, 2026).
 */

/** School days (Monday to Friday) a term lasts: at least and at most. */
export const TERM_SCHOOL_DAYS = { min: 68, max: 70 };

const DAY_MS = 86_400_000;
const pretty = (/** @type {string} */ date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const toMs = (/** @type {string} */ date) => Date.parse(`${date}T00:00:00Z`);

/**
 * The school days (Monday to Friday) from one date to another, both counted.
 * @param {string} start  YYYY-MM-DD
 * @param {string} end
 */
export function schoolDays(start, end) {
  if (!start || !end || end < start) return 0;
  const first = toMs(start);
  const total = Math.round((toMs(end) - first) / DAY_MS) + 1;
  const firstWeekday = new Date(first).getUTCDay();
  let count = Math.floor(total / 7) * 5;
  for (let day = 0; day < total % 7; day += 1) {
    const weekday = (firstWeekday + Math.floor(total / 7) * 7 + day) % 7;
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

/**
 * The date of the school day that is `count` school days from `start` (start itself counts as 1
 * when it is a weekday). A Saturday or Sunday start moves to the Monday.
 * @param {string} start
 * @param {number} count
 */
export function addSchoolDays(start, count) {
  let ms = toMs(start);
  let left = count;
  for (;;) {
    const weekday = new Date(ms).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      left -= 1;
      if (left === 0) return new Date(ms).toISOString().slice(0, 10);
    }
    ms += DAY_MS;
  }
}

/**
 * The first school day on or after a date.
 * @param {string} date
 */
export function nextSchoolDay(date) {
  return addSchoolDays(date, 1);
}

/**
 * "2026-2027" for a school year whose first day is in 2026, or "" without a date.
 * @param {string} startDate  YYYY-MM-DD
 */
export function yearName(startDate) {
  const year = Number(startDate?.slice(0, 4));
  return startDate && Number.isFinite(year) ? `${year}-${year + 1}` : "";
}

/**
 * The last day a school year starting on this date may have: one year later, less a day.
 * @param {string} startDate
 */
export function latestEnd(startDate) {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return new Date(date.getTime() - DAY_MS).toISOString().slice(0, 10);
}

/**
 * What is wrong with a school year's dates, per field, in plain words. Empty when all is right.
 * @param {{ start_date: string, end_date: string }} draft
 * @param {{ id: number, name: string, start_date: string, end_date: string }[]} years  the others
 * @param {number | null} [editingId]  the year being changed, left out of the checks
 * @param {number} [termCount]  its terms: the school year must hold that many terms of 68 school days
 * @returns {{ start_date?: string, end_date?: string }}
 */
export function yearProblems(draft, years, editingId = null, termCount = 1) {
  /** @type {{ start_date?: string, end_date?: string }} */
  const problems = {};
  const others = years.filter(({ id }) => id !== editingId);
  if (!draft.start_date) problems.start_date = "Choose the first day of the school year.";
  if (!draft.end_date) problems.end_date = "Choose the last day of the school year.";
  if (problems.start_date) return problems;

  const name = yearName(draft.start_date);
  const sameName = others.find((year) => year.name === name);
  if (sameName) {
    problems.start_date = `S.Y. ${name} already exists. Start the new school year in ${Number(name.slice(0, 4)) + 1}.`;
    return problems;
  }
  if (problems.end_date) return problems;

  if (draft.end_date <= draft.start_date) {
    problems.end_date = "The last day must be after the first day.";
  } else if (draft.end_date > latestEnd(draft.start_date)) {
    problems.end_date = `A school year is one year at most: end it by ${pretty(latestEnd(draft.start_date))}.`;
  } else {
    // Long enough for its terms (Nov 25, 2026): not a few weeks or months only.
    const days = schoolDays(draft.start_date, draft.end_date);
    const needed = TERM_SCHOOL_DAYS.min * Math.max(1, termCount);
    if (days < needed) problems.end_date = `Too short: this school year has ${days} school days, but ${termCount > 1 ? `${termCount} terms of ${TERM_SCHOOL_DAYS.min} to ${TERM_SCHOOL_DAYS.max}` : `a term of ${TERM_SCHOOL_DAYS.min} to ${TERM_SCHOOL_DAYS.max}`} school days need at least ${needed}. End it by ${pretty(latestEnd(draft.start_date))} at the latest.`;
  }

  const overlap = others.find((year) => year.start_date <= draft.end_date && year.end_date >= draft.start_date);
  if (overlap && !problems.end_date) {
    problems.start_date = `These dates overlap S.Y. ${overlap.name} (${pretty(overlap.start_date)} – ${pretty(overlap.end_date)}). Start after ${pretty(overlap.end_date)}.`;
  }
  return problems;
}

/**
 * What is wrong with each term, by its place in the list. Empty when all is right.
 * @param {{ name: string, start_date: string, end_date: string }[]} terms
 * @param {{ start_date: string, end_date: string }} year
 * @returns {{ index: number, field: "name" | "start_date" | "end_date", message: string }[]}
 */
export function termProblems(terms, year) {
  /** @type {{ index: number, field: "name" | "start_date" | "end_date", message: string }[]} */
  const problems = [];
  const seen = new Set();
  terms.forEach((term, index) => {
    const label = term.name?.trim() || `Part ${index + 1}`;
    const key = term.name?.trim().toLowerCase();
    if (!key) problems.push({ index, field: "name", message: "Give this part a name." });
    else if (seen.has(key)) problems.push({ index, field: "name", message: `Another part is already called ${term.name.trim()}.` });
    seen.add(key);

    if (!term.start_date) problems.push({ index, field: "start_date", message: "Choose the day it starts." });
    if (!term.end_date) problems.push({ index, field: "end_date", message: "Choose the day it ends." });
    if (!term.start_date || !term.end_date) return;

    const previous = terms[index - 1];
    if (term.end_date <= term.start_date) problems.push({ index, field: "end_date", message: `${label} must end after it starts.` });
    else {
      // 68 to 70 school days, Monday to Friday (Nov 25, 2026).
      const days = schoolDays(term.start_date, term.end_date);
      if (days < TERM_SCHOOL_DAYS.min) problems.push({ index, field: "end_date", message: `${label} has ${days} school days: a term has ${TERM_SCHOOL_DAYS.min} to ${TERM_SCHOOL_DAYS.max}. End it on ${pretty(addSchoolDays(term.start_date, TERM_SCHOOL_DAYS.min))} to ${pretty(addSchoolDays(term.start_date, TERM_SCHOOL_DAYS.max))}.` });
      else if (days > TERM_SCHOOL_DAYS.max) problems.push({ index, field: "end_date", message: `${label} has ${days} school days: a term has ${TERM_SCHOOL_DAYS.min} to ${TERM_SCHOOL_DAYS.max}. End it on ${pretty(addSchoolDays(term.start_date, TERM_SCHOOL_DAYS.min))} to ${pretty(addSchoolDays(term.start_date, TERM_SCHOOL_DAYS.max))}.` });
    }
    if (year.start_date && term.start_date < year.start_date) problems.push({ index, field: "start_date", message: `${label} starts before the school year (${pretty(year.start_date)}).` });
    if (year.end_date && term.end_date > year.end_date) problems.push({ index, field: "end_date", message: `${label} ends after the school year (${pretty(year.end_date)}).` });
    if (previous?.end_date && term.start_date <= previous.end_date) problems.push({ index, field: "start_date", message: `${label} must start after ${previous.name?.trim() || `part ${index}`} ends (${pretty(previous.end_date)}).` });
  });
  return problems;
}
