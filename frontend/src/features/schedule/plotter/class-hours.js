// @ts-check
/**
 * The class hours of a section's session: its periods, BREAK and (Senior High) HGP time. The Class
 * Hours page was removed (team decision, Nov 29, 2026): they are set in step 2 of the Schedule
 * Plotter with these forms ("Use a preset", "HGP time"), or made by themselves from a typed class
 * time. A session's first schedule is Monday – Friday. Times are in 12-hour form.
 */
import { SHIFT_LABELS, shiftHoursProblem, shiftHoursText } from "@/lib/shifts.js";
import { h, replace } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { buildField, openFormDialog } from "@/components/form-dialog.js";
import { openDialog, setBusy } from "@/components/dialog.js";
import { toast } from "@/components/toast.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { DAY_NAMES } from "@/lib/schedule.js";
import { formatTime, minutesBetween, timeRange } from "@/lib/time.js";

/**
 * The rows of a preset bell schedule, one after another from the start time: periods of the same
 * length, with a recess and a lunch after the chosen periods. Null when it does not fit in one day,
 * or a break comes after a period that does not exist.
 * @param {{ rows: number, start: string, periodMinutes: number, gapMinutes?: number, recess: { after: number, minutes: number }, lunch: { after: number, minutes: number } }} options
 *   gapMinutes: minutes between two periods in a row (a passing time), 0 by default
 * @returns {{ is_break: boolean, label: string, start_time: string, end_time: string }[] | null}
 */
export function presetRows(options) {
  const toMinutes = (/** @type {string} */ time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const toTime = (/** @type {number} */ minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const breaks = [{ ...options.recess, label: "BREAK" }, { ...options.lunch, label: "Lunch" }].filter(({ minutes }) => minutes > 0);
  const periods = options.rows - breaks.length;
  if (breaks.some(({ after }) => after < 1 || after >= periods) || options.periodMinutes < 1) return null;

  const gap = Math.max(0, options.gapMinutes ?? 0);
  const rows = [];
  let time = toMinutes(options.start);
  for (let period = 1; period <= periods; period += 1) {
    rows.push({ is_break: false, label: "", start_time: toTime(time), end_time: toTime(time + options.periodMinutes) });
    time += options.periodMinutes;
    let hadBreak = false;
    for (const { after, minutes, label } of breaks) {
      if (after === period) {
        rows.push({ is_break: true, label, start_time: toTime(time), end_time: toTime(time + minutes) });
        time += minutes;
        hadBreak = true;
      }
    }
    // A passing time between two periods in a row; a recess or lunch already gives one.
    if (!hadBreak && period < periods) time += gap;
  }
  return time < 24 * 60 ? rows : null;
}

/**
 * The row a new or changed time would overlap in the same bell schedule, said in plain words, or null.
 * Times are [start, end): a row that ends at 7:15 does not overlap one that starts at 7:15.
 * @param {{ id: number, start_time: string, end_time: string, is_break: boolean, label?: string | null, period_no?: number | null }[]} slots
 * @param {string | null} start  "HH:MM"
 * @param {string | null} end
 * @param {number | null} [exceptId]  the row being edited
 * @returns {string | null}
 */
export function slotOverlap(slots, start, end, exceptId = null) {
  if (!start || !end || end <= start) return null;
  const other = slots.find((slot) => slot.id !== exceptId && slot.start_time.slice(0, 5) < end && slot.end_time.slice(0, 5) > start);
  if (!other) return null;
  const name = other.is_break ? other.label || "the break" : `Period ${other.period_no ?? ""}`.trim();
  return `This overlaps ${name} (${timeRange(other.start_time, other.end_time)}). Choose a time before or after it.`;
}

/**
 * Time between two rows that is neither a period nor a break (like 7:15 – 7:45), so it is seen at
 * once instead of being missed. Rows are in time order.
 * @param {{ start_time: string, end_time: string, is_break: boolean, label?: string | null, period_no?: number | null }[]} slots
 * @returns {{ after: number, start: string, end: string, minutes: number }[]}  after: the index of the row before the gap
 */
export function gapsBetween(slots) {
  const sorted = [...slots].sort((a, b) => a.start_time.localeCompare(b.start_time));
  /** @type {{ after: number, start: string, end: string, minutes: number }[]} */
  const gaps = [];
  sorted.forEach((slot, index) => {
    const next = sorted[index + 1];
    if (next && slot.end_time.slice(0, 5) < next.start_time.slice(0, 5)) {
      gaps.push({ after: index, start: slot.end_time.slice(0, 5), end: next.start_time.slice(0, 5), minutes: minutesBetween(slot.end_time.slice(0, 5), next.start_time.slice(0, 5)) });
    }
  });
  return gaps;
}

/**
 * The name of a schedule, made from its days (Nov 25, 2026: the days are chosen, the name is never
 * typed): "Monday – Thursday" for days in a row, "Friday" for one day, "Monday, Wednesday" otherwise.
 * @param {number[]} days  1 = Monday ... 5 = Friday
 */
export function dayPatternName(days) {
  const sorted = [...new Set(days.map(Number))].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sorted.length === 1) return DAY_NAMES[sorted[0]];
  const inRow = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  return inRow ? `${DAY_NAMES[sorted[0]]} – ${DAY_NAMES[sorted[sorted.length - 1]]}` : sorted.map((day) => DAY_NAMES[day]).join(", ");
}

/**
 * The rows of a preset from the first period's start to the last period's end (Nov 25, 2026): as
 * many periods of the same length as fit, with the recess and lunch after the chosen periods, and
 * (Senior High) an asynchronous session at the end. Null when not even one period fits.
 * @param {{ start: string, end: string, periodMinutes: number, gapMinutes?: number, recess: { after: number, minutes: number }, lunch: { after: number, minutes: number }, asyncMinutes?: number }} options
 * @returns {{ is_break: boolean, is_async?: boolean, label: string, start_time: string, end_time: string }[] | null}
 */
export function rowsBetween(options) {
  const toMinutes = (/** @type {string} */ time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const toTime = (/** @type {number} */ minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  if (!options.start || !options.end || options.end <= options.start || options.periodMinutes < 1) return null;
  const breaks = [options.recess, options.lunch].filter(({ minutes }) => minutes > 0).length;
  const asyncMinutes = Math.max(0, options.asyncMinutes ?? 0);
  // The asynchronous session is the last period (a lunch may come just before it), only longer or
  // shorter: it is made as one more period, then given its own minutes.
  const extra = asyncMinutes > 0 ? 1 : 0;
  for (let periods = 30; periods >= 1; periods -= 1) {
    /** @type {{ is_break: boolean, is_async?: boolean, label: string, start_time: string, end_time: string }[] | null} */
    const rows = presetRows({ rows: periods + extra + breaks, start: options.start, periodMinutes: options.periodMinutes, gapMinutes: options.gapMinutes, recess: options.recess, lunch: options.lunch });
    if (!rows) continue;
    if (extra) {
      const last = rows[rows.length - 1];
      rows[rows.length - 1] = { is_break: false, is_async: true, label: "Asynchronous session", start_time: last.start_time, end_time: toTime(toMinutes(last.start_time) + asyncMinutes) };
    }
    if (rows[rows.length - 1].end_time <= options.end) return rows;
  }
  return null;
}

/**
 * The rows of a Senior High day, like the official class program (Nov 25, 2026): face-to-face blocks
 * from the first start to the last end with a BREAK after the chosen block, then a BREAK and the
 * asynchronous session right after the last block. Null when not even one block fits, or the BREAK
 * comes after the last block.
 * @param {{ start: string, end: string, blockMinutes: number, breakAfter: number, breakMinutes: number, lunchMinutes: number, asyncMinutes: number }} options
 * @returns {{ is_break: boolean, is_async?: boolean, label: string, start_time: string, end_time: string }[] | null}
 */
export function seniorHighRows(options) {
  const toMinutes = (/** @type {string} */ time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const toTime = (/** @type {number} */ minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  if (!options.start || !options.end || options.end <= options.start || options.blockMinutes < 1) return null;
  for (let blocks = 12; blocks >= 1; blocks -= 1) {
    if (options.breakAfter >= blocks) continue;
    /** @type {{ is_break: boolean, is_async?: boolean, label: string, start_time: string, end_time: string }[] | null} */
    const rows = presetRows({ rows: blocks + 1, start: options.start, periodMinutes: options.blockMinutes, recess: { after: options.breakAfter, minutes: options.breakMinutes }, lunch: { after: 0, minutes: 0 } });
    if (!rows || rows[rows.length - 1].end_time > options.end) continue;
    const lunchFrom = toMinutes(rows[rows.length - 1].end_time);
    const asyncFrom = lunchFrom + options.lunchMinutes;
    rows.push({ is_break: true, label: "BREAK", start_time: toTime(lunchFrom), end_time: toTime(asyncFrom) });
    rows.push({ is_break: false, is_async: true, label: "Asynchronous session", start_time: toTime(asyncFrom), end_time: toTime(asyncFrom + options.asyncMinutes) });
    return rows;
  }
  return null;
}

/* ---------- The forms, used by step 2 of the Schedule Plotter ---------- */

/**
 * The preset's rows from the form's values.
 * @param {Record<string, any>} values
 */
const presetFrom = (values) =>
  rowsBetween({
    start: values.start ?? "",
    end: values.end ?? "",
    periodMinutes: Number(values.periodMinutes),
    gapMinutes: Number(values.gapMinutes ?? 0),
    recess: { after: Number(values.recessAfter ?? 0), minutes: Number(values.recessMinutes ?? 0) },
    lunch: { after: Number(values.lunchAfter ?? 0), minutes: Number(values.lunchMinutes ?? 0) },
    asyncMinutes: Number(values.asyncMinutes ?? 0),
  });

/**
 * Senior High AM and PM: the day of the official class program (Nov 25, 2026). The face-to-face
 * blocks are typed; the BREAK after them and the asynchronous session follow by themselves. A
 * preview under the fields shows the rows and the total while the values change.
 * @param {any} pattern
 */
const seniorHighPresetForm = (pattern) => {
  const isAm = pattern.shift === "AM";
  const until = pattern.face_to_face_until;
  const preview = h("div", { class: "space-y-1 rounded-lg border bg-surface-muted p-3 text-sm", "aria-live": "polite" });
  /** @param {Record<string, any>} values */
  const rowsOf = (values) => seniorHighRows({ start: values.start ?? "", end: values.end ?? "", blockMinutes: Number(values.blockMinutes), breakAfter: Number(values.breakAfter), breakMinutes: Number(values.breakMinutes), lunchMinutes: Number(values.lunchMinutes), asyncMinutes: Number(values.asyncMinutes) });
  /** Shows the rows and the total, and says what is wrong (or null). @param {Record<string, any>} values */
  const problemAndPreview = (values) => {
    const problem = (() => {
      if (!values.start || !values.end) return null;
      if (values.end <= values.start) return "The last face-to-face block must end after the first one starts.";
      const windowProblem = shiftHoursProblem(pattern.shift_window, values.start, null);
      if (windowProblem) return windowProblem.replace("a row", "a block");
      if (until && values.end > until) return `Face-to-face blocks end by ${formatTime(until)}: then come the BREAK and the asynchronous session.`;
      if ([values.blockMinutes, values.breakMinutes, values.lunchMinutes, values.asyncMinutes].some((value) => !(Number(value) > 0))) return null;
      const rows = rowsOf(values);
      if (!rows) return `The BREAK must come after a block that is not the last one. Choose an earlier block, or a later last end.`;
      const last = rows[rows.length - 1];
      return shiftHoursProblem(pattern.shift_window, null, last.end_time)?.replace("a row", `the asynchronous session (${timeRange(last.start_time, last.end_time)})`) ?? null;
    })();
    const rows = problem ? null : rowsOf(values);
    replace(
      preview,
      h("p", { class: "font-semibold text-accent" }, "Preview"),
      rows
        ? [
            h("ul", { class: "space-y-0.5" }, rows.map((row) => h("li", { class: `flex justify-between gap-3 ${row.is_break ? "font-semibold uppercase text-muted-foreground" : ""}` }, h("span", null, timeRange(row.start_time, row.end_time)), h("span", null, row.is_break ? "BREAK" : row.is_async ? "ASYNCHRONOUS SESSION" : `Face-to-face (${minutesBetween(row.start_time, row.end_time)} mins)`)))),
            h("p", { class: "border-t pt-1 font-medium" }, (() => { const total = rows.filter((row) => !row.is_break).reduce((sum, row) => sum + minutesBetween(row.start_time, row.end_time), 0); return `Total: ${total} minutes / ${Math.round((total / 60) * 10) / 10} hours (classes, like the class program; ${timeRange(rows[0].start_time, rows[rows.length - 1].end_time)})`; })()),
          ]
        : h("p", { class: "text-muted-foreground" }, problem ?? "Fill in the times to see the rows."),
    );
    return problem;
  };
  const blockChoices = Array.from({ length: 6 }, (_, index) => ({ value: index + 1, label: `After block ${index + 1}` }));
  openFormDialog({
    title: `Use a preset for ${pattern.name}`,
    description: `Senior High, ${SHIFT_LABELS[pattern.shift]}: face-to-face blocks${until ? ` until ${formatTime(until)}` : ""}, a BREAK, then the asynchronous session, like the class program.${pattern.slots.length ? " The rows already there are replaced." : ""}`,
    fields: [
      { name: "start", label: "First block starts", type: "time", required: true, value: pattern.shift_window?.from ?? "06:00", check: (/** @type {any} */ _value, /** @type {Record<string, any>} */ values) => problemAndPreview(values) },
      { name: "end", label: "Last face-to-face block ends", type: "time", required: true, value: until ?? (isAm ? "12:20" : "16:20"), help: until ? `By ${formatTime(until)} at the latest.` : "The BREAK and the asynchronous session come after it.", check: (/** @type {any} */ _value, /** @type {Record<string, any>} */ values) => problemAndPreview(values) },
      { name: "blockMinutes", label: "Minutes per block", type: "number", required: true, min: 1, max: 240, value: 120 },
      { name: "breakAfter", label: "BREAK comes", type: "select", required: true, value: isAm ? 2 : 1, options: blockChoices },
      { name: "breakMinutes", label: "BREAK minutes", type: "number", required: true, min: 1, max: 120, value: 20 },
      { name: "lunchMinutes", label: "BREAK after the face-to-face blocks (minutes)", type: "number", required: true, min: 1, max: 180, value: 60, help: isAm ? "Like 12:20 – 1:20 PM." : "Right after the last block." },
      { name: "asyncMinutes", label: "Asynchronous session (minutes)", type: "number", required: true, min: 1, max: 240, value: 90, help: "Right after the BREAK. Its classes need no room." },
    ],
    extra: preview,
    submitLabel: "Make the rows",
    onSubmit: async (values) => {
      const problem = problemAndPreview(values);
      if (problem) throw new Error(problem);
      const rows = /** @type {NonNullable<ReturnType<typeof seniorHighRows>>} */ (rowsOf(values));
      await changeRecord(`/day-patterns/${pattern.id}/slots/preset`, "POST", { slots: rows });
      return `${pattern.name} now has ${rows.filter((row) => !row.is_break && !row.is_async).length} face-to-face blocks, a BREAK and the asynchronous session.`;
    },
  });
  problemAndPreview({ start: pattern.shift_window?.from ?? "06:00", end: until ?? (isAm ? "12:20" : "16:20"), blockMinutes: 120, breakAfter: isAm ? 2 : 1, breakMinutes: 20, lunchMinutes: 60, asyncMinutes: 90 });
};

/**
 * Junior High (Nov 26, 2026): periods of the same length from the first start to the last end, with
 * one BREAK after the chosen period. No passing time and no lunch row. The settings sit on the left
 * in three small groups, and a live preview of the day on the right (below them on phones).
 * @param {any} pattern
 */
const juniorHighPresetForm = (pattern) => {
  const hoursWindow = pattern.shift_window;
  const hours = shiftHoursText(hoursWindow)?.replace(/^.*?: /, "") ?? null;
  const recheck = () => draw();
  const fields = {
    start: buildField({ name: "start", label: "First period starts", type: "time", required: true, value: hoursWindow?.from ?? "07:00" }, recheck),
    end: buildField({ name: "end", label: "Last period ends", type: "time", required: true, value: hoursWindow?.to ?? "12:00" }, recheck),
    periodMinutes: buildField({ name: "periodMinutes", label: "Minutes per period", type: "number", required: true, min: 1, max: 180, value: 45 }, recheck),
    breakAfter: buildField({ name: "breakAfter", label: "BREAK comes", type: "select", required: true, value: 3, options: afterChoices }, recheck),
    breakMinutes: buildField({ name: "breakMinutes", label: "BREAK minutes", type: "number", required: true, min: 1, max: 120, value: 20 }, recheck),
  };
  /** @returns {Record<string, any>} */
  const valuesOf = () => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.read()]));
  /** @param {Record<string, any>} values */
  const rowsOf = (values) => rowsBetween({ start: values.start ?? "", end: values.end ?? "", periodMinutes: Number(values.periodMinutes), recess: { after: Number(values.breakAfter), minutes: Number(values.breakMinutes) }, lunch: { after: 0, minutes: 0 } });

  /** What is wrong, said on the field it is about. @param {Record<string, any>} values @returns {{ field: keyof typeof fields, message: string } | null} */
  const problemOf = (values) => {
    if (!values.start) return { field: "start", message: "Choose when the first period starts." };
    if (!values.end) return { field: "end", message: "Choose when the last period ends." };
    const startProblem = shiftHoursProblem(hoursWindow, values.start, null);
    if (startProblem) return { field: "start", message: startProblem.replace("a row", "the first period") };
    if (values.end <= values.start) return { field: "end", message: "The last period must end after the first one starts." };
    const endProblem = shiftHoursProblem(hoursWindow, null, values.end);
    if (endProblem) return { field: "end", message: endProblem.replace("a row", "the last period") };
    if (!(Number(values.periodMinutes) > 0)) return { field: "periodMinutes", message: "Type the minutes of one period, like 45." };
    if (!(Number(values.breakMinutes) > 0)) return { field: "breakMinutes", message: "Type the minutes of the BREAK, like 20." };
    const rows = rowsOf(values);
    if (!rows) return { field: "end", message: "Not even one period fits between these times. Choose a later end, or fewer minutes per period." };
    const periods = rows.filter((row) => !row.is_break).length;
    if (Number(values.breakAfter) >= periods) return { field: "breakAfter", message: `Only ${periods} periods fit, so the BREAK must come after period 1 to ${periods - 1}.` };
    return null;
  };

  /** Quick choices under a minutes field, like 40 · 45 · 50 · 60. @param {keyof typeof fields} name @param {number[]} choices */
  const quickChoices = (name, choices) => {
    const input = /** @type {HTMLInputElement} */ (fields[name].element.querySelector("input"));
    const row = h("div", { class: "flex flex-wrap gap-2", role: "group", "aria-label": `Quick choices for ${name === "periodMinutes" ? "minutes per period" : "BREAK minutes"}` });
    const paint = () => replace(row, choices.map((minutes) => {
      const isOn = Number(input.value) === minutes;
      return h("button", { type: "button", "aria-pressed": String(isOn), class: `min-h-11 min-w-14 rounded-full border px-3 text-sm font-medium transition-colors ${isOn ? "border-brand bg-brand text-white" : "bg-surface hover:border-brand hover:text-brand"}`, onclick: () => { input.value = String(minutes); draw(); } }, `${minutes}`);
    }));
    input.addEventListener("input", paint);
    paint();
    return { row, paint };
  };
  const periodChips = quickChoices("periodMinutes", [40, 45, 50, 60]);
  const breakChips = quickChoices("breakMinutes", [15, 20, 30]);

  /** One group of settings: a numbered heading and its fields. @param {number} step @param {string} title @param {string} text @param {import("@/lib/dom.js").Child[]} children */
  const group = (step, title, text, children) =>
    h(
      "section",
      { class: "space-y-4 rounded-xl border bg-surface p-4" },
      h(
        "div",
        { class: "flex items-start gap-3" },
        h("span", { class: "grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand", "aria-hidden": "true" }, String(step)),
        h("div", null, h("h3", { class: "font-semibold" }, title), h("p", { class: "text-small text-muted-foreground" }, text)),
      ),
      ...children,
    );

  const preview = h("div", { class: "space-y-3", "aria-live": "polite" });
  const submit = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "btn btn-primary", onclick: () => save() }, icon("check"), "Make the rows"));

  /** A small number tile above the preview. @param {string} label @param {string} value */
  const tile = (label, value) => h("div", { class: "rounded-lg bg-surface p-2 text-center shadow-sm" }, h("p", { class: "text-lg font-bold leading-tight text-brand" }, value), h("p", { class: "text-xs text-muted-foreground" }, label));

  const draw = () => {
    periodChips.paint();
    breakChips.paint();
    const values = valuesOf();
    const problem = problemOf(values);
    for (const [name, field] of Object.entries(fields)) field.setError(problem && problem.field === name && values[name] !== null && values[name] !== "" ? problem.message : null);
    const rows = problem ? null : rowsOf(values);
    submit.disabled = !rows;
    if (!rows) {
      replace(preview, h("div", { class: "flex gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground" }, icon(problem ? "warning" : "info", `size-5 ${problem ? "text-warning" : ""}`), h("p", null, problem?.message ?? "Fill in the times to see the day.")));
      return;
    }
    const classes = rows.filter((row) => !row.is_break);
    const total = classes.reduce((sum, row) => sum + minutesBetween(row.start_time, row.end_time), 0);
    const hoursText = `${Math.round((total / 60) * 10) / 10}`;
    replace(
      preview,
      h("div", { class: "grid grid-cols-3 gap-2" }, tile("periods", String(classes.length)), tile("hours of classes", hoursText), tile("last period ends", formatTime(rows[rows.length - 1].end_time))),
      h(
        "ol",
        { class: "overflow-hidden rounded-xl border bg-surface", "aria-label": "Preview of the day" },
        rows.map((row) => {
          const minutes = minutesBetween(row.start_time, row.end_time);
          return row.is_break
            ? h("li", { class: "flex items-center gap-3 border-t border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 first:border-t-0 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100" },
                h("span", { class: "grid size-7 shrink-0 place-items-center rounded-full bg-amber-200 dark:bg-amber-800", "aria-hidden": "true" }, icon("clock", "size-4")),
                h("span", { class: "flex-1 text-sm font-semibold tracking-wide" }, "BREAK"),
                h("span", { class: "text-sm tabular-nums" }, timeRange(row.start_time, row.end_time)),
                h("span", { class: "w-16 text-right text-xs" }, `${minutes} mins`))
            : h("li", { class: "flex items-center gap-3 border-t px-3 py-2 first:border-t-0" },
                h("span", { class: "grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand", "aria-hidden": "true" }, String(classes.indexOf(row) + 1)),
                h("span", { class: "flex-1 text-sm font-medium" }, `Period ${classes.indexOf(row) + 1}`),
                h("span", { class: "text-sm tabular-nums" }, timeRange(row.start_time, row.end_time)),
                h("span", { class: "w-16 text-right text-xs text-muted-foreground" }, `${minutes} mins`));
        }),
      ),
      h("p", { class: "flex items-center gap-2 text-small text-success" }, icon("circle-check", "size-4"), `${total} minutes of classes${hours ? `, inside the ${SHIFT_LABELS[pattern.shift]} (${hours})` : ""}.`),
    );
  };

  const save = async () => {
    const values = valuesOf();
    const problem = problemOf(values);
    if (problem) {
      fields[problem.field].setError(problem.message);
      return;
    }
    const rows = /** @type {NonNullable<ReturnType<typeof rowsBetween>>} */ (rowsOf(values));
    setBusy(submit, true);
    try {
      await changeRecord(`/day-patterns/${pattern.id}/slots/preset`, "POST", { slots: rows });
      const periods = rows.filter((row) => !row.is_break).length;
      toast.success(`${pattern.name} now has ${periods} ${periods === 1 ? "period" : "periods"} and a BREAK, ${timeRange(rows[0].start_time, rows[rows.length - 1].end_time)}.`);
      close();
    } catch (error) {
      setBusy(submit, false);
      toast.error(error);
    }
  };

  const { close } = openDialog({
    title: `Use a preset for ${pattern.name}`,
    description: "Choose the times and the BREAK; the periods are made by themselves.",
    size: "xl",
    body: h(
      "div",
      { class: "space-y-4" },
      h(
        "div",
        { class: "flex flex-wrap items-center gap-2 text-small" },
        h("span", { class: "inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 font-semibold text-brand" }, icon("clock", "size-4"), `Junior High · ${SHIFT_LABELS[pattern.shift]}${hours ? ` · ${hours}` : ""}`),
        pattern.slots.length ? h("span", { class: "inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-amber-900 dark:bg-amber-950 dark:text-amber-100" }, icon("info", "size-4"), "The rows already there are replaced") : null,
      ),
      h(
        "div",
        { class: "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" },
        h(
          "div",
          { class: "space-y-4" },
          group(1, "School day", hours ? `Inside ${hours}. An earlier end gives fewer periods.` : "An earlier end gives fewer periods.", [h("div", { class: "grid gap-4 sm:grid-cols-2" }, fields.start.element, fields.end.element)]),
          group(2, "Periods", "Every period has the same length.", [fields.periodMinutes.element, periodChips.row]),
          group(3, "BREAK", "One BREAK in the morning or afternoon.", [h("div", { class: "grid gap-4 sm:grid-cols-2" }, fields.breakAfter.element, h("div", { class: "space-y-2" }, fields.breakMinutes.element, breakChips.row))]),
        ),
        h(
          "aside",
          { class: "space-y-3 rounded-xl bg-surface-muted p-4 lg:sticky lg:top-0 lg:self-start", "aria-label": "Preview" },
          h("h3", { class: "flex items-center gap-2 font-semibold text-accent" }, icon("eye", "size-4"), "Preview"),
          preview,
        ),
      ),
    ),
    footer: [h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, "Cancel"), submit],
  });
  draw();
};

/** The choices for "BREAK comes" and "Lunch comes": after period 1 to 11. */
const afterChoices = Array.from({ length: 11 }, (_, index) => ({ value: index + 1, label: `After period ${index + 1}` }));

/**
 * Fill a schedule from the first period's start and the last period's end (Nov 25, 2026): the rows
 * are made by themselves, and a schedule with rows gets new ones (when no class is on them yet).
 * @param {any} pattern
 */
const presetForm = (pattern) => {
  if (pattern.level === "SHS" && (pattern.shift === "AM" || pattern.shift === "PM")) {
    seniorHighPresetForm(pattern);
    return;
  }
  if (pattern.level === "JHS") {
    juniorHighPresetForm(pattern);
    return;
  }
  const isShs = pattern.level === "SHS";
  // Senior High AM: the block schedule of the Master Teacher's class program as the start.
  const defaults = isShs && pattern.shift === "AM" ? { period: 120, recessAfter: 2, recess: 20, lunchAfter: 3, lunch: 60, async: 90, end: "14:50" } : { period: 45, recessAfter: 3, recess: 20, lunchAfter: 5, lunch: 0, async: 0, end: pattern.shift_window?.to ?? "12:00" };
  /** Why the rows do not fit, said on the times while they are chosen. */
  const fitProblem = (/** @type {Record<string, any>} */ values) => {
    if (!values.start || !values.end) return null;
    if (values.end <= values.start) return "The last period must end after the first one starts.";
    const windowProblem = shiftHoursProblem(pattern.shift_window, values.start, null) ?? shiftHoursProblem(pattern.shift_window, null, values.end);
    if (windowProblem) return windowProblem.replace("a row", "a period");
    const rows = presetFrom(values);
    if (!rows) return "Not even one period fits between these times. Choose a later end, or fewer minutes per period.";
    // A break may come before the asynchronous session too, so it counts as a period here.
    const periods = rows.filter((row) => !row.is_break).length;
    for (const [label, after, minutes] of /** @type {const} */ ([["BREAK", "recessAfter", "recessMinutes"], ["lunch", "lunchAfter", "lunchMinutes"]])) {
      if (Number(values[minutes] ?? 0) > 0 && Number(values[after]) >= periods) return `Only ${periods} periods fit, so the ${label} must come after period 1 to ${periods - 1} (or set its minutes to 0).`;
    }
    return null;
  };
  openFormDialog({
    title: `Use a preset for ${pattern.name}`,
    description: `Choose when the first period starts and the last one ends: the periods, recess and lunch are made by themselves.${pattern.slots.length ? " The rows already there are replaced." : ""}${shiftHoursText(pattern.shift_window) ? ` ${shiftHoursText(pattern.shift_window)}.` : ""}`,
    fields: [
      { name: "start", label: "First period starts", type: "time", required: true, value: pattern.shift_window?.from ?? "07:00", check: (/** @type {any} */ _value, /** @type {Record<string, any>} */ values) => fitProblem(values) },
      { name: "end", label: "Last period ends", type: "time", required: true, value: defaults.end, help: "Periods are added until this time; an earlier end gives fewer periods.", check: (/** @type {any} */ _value, /** @type {Record<string, any>} */ values) => fitProblem(values) },
      { name: "periodMinutes", label: "Minutes per period", type: "number", required: true, min: 1, max: 180, value: defaults.period, help: "Like 45, or 120 for Senior High blocks." },
      { name: "gapMinutes", label: "Minutes between periods", type: "number", min: 0, max: 60, value: 0, help: "A passing time between periods; 0 for none." },
      { name: "recessAfter", label: "BREAK comes", type: "select", value: defaults.recessAfter, options: afterChoices },
      { name: "recessMinutes", label: "BREAK minutes", type: "number", min: 0, value: defaults.recess, help: "0 leaves it out" },
      { name: "lunchAfter", label: "Lunch comes", type: "select", value: defaults.lunchAfter, options: afterChoices },
      { name: "lunchMinutes", label: "Lunch minutes", type: "number", min: 0, value: defaults.lunch, help: "0 leaves it out" },
      ...(isShs ? [{ name: "asyncMinutes", label: "Asynchronous session at the end (minutes)", type: /** @type {const} */ ("number"), min: 0, max: 240, value: defaults.async, help: "Like 90. Its classes need no room. 0 leaves it out." }] : []),
    ],
    submitLabel: "Make the rows",
    onSubmit: async (values) => {
      const problem = fitProblem(values);
      if (problem) throw new Error(problem);
      const rows = /** @type {NonNullable<ReturnType<typeof rowsBetween>>} */ (presetFrom(values));
      await changeRecord(`/day-patterns/${pattern.id}/slots/preset`, "POST", { slots: rows });
      const periods = rows.filter((row) => !row.is_break).length;
      return `${pattern.name} now has ${periods} ${periods === 1 ? "period" : "periods"}, ${timeRange(rows[0].start_time, rows[rows.length - 1].end_time)}.`;
    },
  });
};

/**
 * The fixed HGP day and time of each grade of a department (team decision, Nov 30, 2026): listed with
 * Edit and Delete, and Add for a grade that has none. Set by a day and a time, no blocks; the plotter
 * shows Homeroom Guidance at this time.
 * @param {{ schoolYearId: number, level: "JHS" | "SHS" }} props
 */
export async function openHomeroomTimes({ schoolYearId, level }) {
  const limit = level === "SHS" ? 60 : 40;
  const list = h("div", { class: "space-y-3" });
  const dayOptions = [1, 2, 3, 4, 5].map((day) => ({ value: day, label: DAY_NAMES[day] }));
  /** @type {any[]} */
  let grades = [];
  /** @type {any[]} */
  let times = [];

  /** Adds or edits one grade's HGP time. @param {any} [time] */
  const timeForm = (time = null) => {
    const free = grades.filter((grade) => grade.id === time?.grade_level_id || !times.some((item) => item.grade_level_id === grade.id));
    openFormDialog({
      title: time ? `HGP time of Grade ${time.grade}` : "Add an HGP time",
      description: `At most ${limit} minutes a week. The plotter shows Homeroom Guidance at this day and time.`,
      fields: [
        { name: "grade_level_id", label: "Grade", type: "select", required: true, value: time?.grade_level_id ?? free[0]?.id ?? "", disabled: !!time, options: free.map((grade) => ({ value: grade.id, label: `Grade ${grade.grade}` })) },
        { name: "day", label: "Day", type: "select", required: true, value: time?.day ?? 5, options: dayOptions },
        { name: "start_time", label: "Start time", type: "time", required: true, value: time?.start_time ?? "" },
        {
          name: "end_time",
          label: "End time",
          type: "time",
          required: true,
          value: time?.end_time ?? "",
          check: (end, values) => {
            if (!end || !values.start_time) return null;
            const minutes = minutesBetween(values.start_time, end);
            return minutes <= 0 ? "The end time must be after the start time." : minutes > limit ? `HGP takes at most ${limit} minutes.` : null;
          },
        },
      ],
      submitLabel: time ? "Save changes" : "Add",
      onSubmit: async (values) => {
        const body = { grade_level_id: Number(values.grade_level_id), day: Number(values.day), start_time: values.start_time, end_time: values.end_time };
        await changeRecord(time ? `/homeroom-times/${time.id}` : `/school-years/${schoolYearId}/homeroom-times`, time ? "PUT" : "POST", body);
        await draw();
        return `HGP of Grade ${grades.find((grade) => grade.id === body.grade_level_id)?.grade}: ${DAY_NAMES[body.day]}, ${timeRange(body.start_time, body.end_time)}.`;
      },
    });
  };

  const draw = async () => {
    try {
      const [options, all] = await Promise.all([getRecords(`/school-years/${schoolYearId}/section-options`), getRecords(`/school-years/${schoolYearId}/homeroom-times`)]);
      grades = options.grade_levels.filter((/** @type {any} */ grade) => grade.level === level);
      times = all.filter((/** @type {any} */ time) => time.level === level);
      const canAdd = grades.some((grade) => !times.some((time) => time.grade_level_id === grade.id));
      replace(
        list,
        times.length === 0
          ? h("p", { class: "text-sm text-muted-foreground" }, "No HGP time yet.")
          : h("ul", { class: "divide-y rounded-lg border" }, times.map((time) =>
              h("li", { class: "flex flex-wrap items-center justify-between gap-2 px-3 py-2" },
                h("span", { class: "text-sm" }, h("span", { class: "font-semibold" }, `Grade ${time.grade}`), ` · ${DAY_NAMES[time.day]}, ${timeRange(time.start_time, time.end_time)}`),
                h("span", { class: "flex gap-1" },
                  h("button", { type: "button", class: "btn btn-outline", "aria-label": `Edit the HGP time of Grade ${time.grade}`, onclick: () => timeForm(time) }, icon("pencil"), "Edit"),
                  h("button", {
                    type: "button",
                    class: "btn btn-outline text-danger",
                    "aria-label": `Delete the HGP time of Grade ${time.grade}`,
                    onclick: async () => {
                      try {
                        await changeRecord(`/homeroom-times/${time.id}`, "DELETE");
                        toast.success(`The HGP time of Grade ${time.grade} was removed.`);
                        await draw();
                      } catch (error) {
                        toast.error(error);
                      }
                    },
                  }, icon("trash"), "Delete"),
                ),
              ),
            )),
        canAdd ? h("button", { type: "button", class: "btn btn-primary", onclick: () => timeForm() }, icon("plus"), "Add") : null,
      );
    } catch (error) {
      toast.error(error);
    }
  };

  const { close } = openDialog({
    title: `HGP times · ${level === "SHS" ? "Senior High" : "Junior High"}`,
    description: "The fixed day and time of Homeroom Guidance for each grade.",
    body: list,
    footer: h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, "Done"),
  });
  await draw();
}

/**
 * The schedules of a section's session, with what the forms need (session hours, HGP time...).
 * When the session has none yet, a Monday – Friday schedule is made first (Nov 29, 2026: there is
 * no Class Hours page any more).
 * @param {number} schoolYearId
 * @param {"JHS" | "SHS"} level
 * @param {string} shift
 * @param {{ create?: boolean }} [options]
 * @returns {Promise<any[]>}
 */
export async function sessionPatterns(schoolYearId, level, shift, { create = false } = {}) {
  const all = await getRecords(`/school-years/${schoolYearId}/day-patterns`);
  const mine = all.filter((/** @type {any} */ pattern) => pattern.level === level && pattern.shift === shift);
  if (mine.length > 0 || !create) return mine;
  const { data } = await changeRecord(`/school-years/${schoolYearId}/day-patterns`, "POST", { name: dayPatternName([1, 2, 3, 4, 5]), days: [1, 2, 3, 4, 5], level, shift });
  return [data];
}

export { presetForm as openClassHoursPreset };
