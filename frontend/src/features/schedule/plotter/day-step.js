// @ts-check
/**
 * Schedule Plotter, step 2 (team decision, Dec 2, 2026): a section's week, one card per day. Each day
 * lists its classes (time, subject, room, teacher) and breaks; "Add Schedule" opens a dialog to type a
 * class time with its subject and teacher, a break, or (Senior High) an asynchronous class. The room is
 * the section's classroom from step 1. Conflicts are said while adding; going on to step 3 asks first.
 * Junior High may add to Monday – Thursday at once; Friday has its own class hours.
 */
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { confirmAction, openDialog, setBusy } from "@/components/dialog.js";
import { skeletonPage } from "@/components/loading.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { timePicker } from "@/components/time-picker.js";
import { toast } from "@/components/toast.js";
import { api, errorMessage } from "@/api/client.js";
import { changeRecord } from "@/api/records.js";
import { assignSlot, clearSlot, conflictDetailsOf, getPlotter, plotterKey, quickAddTeacher, resolvePeriod } from "@/api/schedule.js";
import { assignTeacher, getSectionLoading, teacherHint } from "@/api/teacher-loading.js";
import { watch } from "@/state/cache.js";
import { selectTerm, termState } from "@/state/term.js";
import { DAY_NAMES, FLAG_FIXES, STATUS_COLORS, STATUS_LABELS, addTimeProblem, classProblem, hasSubject, seniorHighProblem, slotOwner } from "@/lib/schedule.js";
import { SHIFT_LABELS } from "@/lib/shifts.js";
import { formatTime, minutesBetween, timeRange } from "@/lib/time.js";
import { flagsPanel, statusNotices } from "./panels.js";
import { plotterSteps } from "./steps.js";

/** @typedef {import("@/lib/schedule.js").Plotter} Plotter */

/**
 * What step 2 must fix before the timetable: nothing placed, or any flag.
 * @param {Plotter} plotter
 * @returns {string[]}
 */
export function stepTwoProblems(plotter) {
  return [plotter.entries.some(hasSubject) ? null : "Add the classes first.", ...plotter.flags.map((flag) => flag.message)].filter((problem) => problem !== null);
}

/** "1 hour", "1.5 hours" or "45 mins". @param {number} minutes */
const lengthText = (minutes) => (minutes % 30 === 0 && minutes >= 60 ? `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}` : `${minutes} mins`);

/** @type {import("@/router.js").RenderPage} */
export async function render(container, { params, navigate }) {
  const term = termState.term;
  if (!term) return;
  const termId = term.id;
  const sectionId = Number(params.sectionId);
  replace(container, skeletonPage());

  /** @type {Plotter} */
  let plotter;
  try {
    plotter = await getPlotter(termId, sectionId);
  } catch {
    replace(container, h("div", { class: "space-y-3 p-4 sm:p-6" }, h("a", { href: "/plotter", class: "btn btn-quiet px-0" }, icon("arrow-left"), "All sections"), h("p", { role: "alert", class: "text-danger" }, "This section is not available in the term selected at the top.")));
    return;
  }
  const ui = { open: new Set([1]), search: /** @type {Record<number, string>} */ ({}) };
  const terms = termState.terms.filter((item) => item.school_year.id === term.school_year.id);

  /** The pattern (bell schedule) of a day. @param {number} day */
  const patternOf = (day) => plotter.patterns.find(({ days }) => days.includes(day));
  /** The class hour of a class (class hours may overlap). @param {number} day @param {string} start */
  const slotOf = (day, start) => slotOwner(patternOf(day)?.slots ?? [], { start_time: start });

  /** A day's rows: the section's classes and the breaks of its bell schedule, in time order. @param {number} day */
  const rowsOf = (day) => {
    const classes = plotter.entries.filter((entry) => entry.day === day && (hasSubject(entry) || entry.activity_id)).map((entry) => ({ kind: /** @type {const} */ ("class"), start: entry.start_time.slice(0, 5), end: entry.end_time.slice(0, 5), entry }));
    const breaks = (patternOf(day)?.slots ?? []).filter((slot) => slot.is_break).map((slot) => ({ kind: /** @type {const} */ ("break"), start: slot.start_time.slice(0, 5), end: slot.end_time.slice(0, 5), slot }));
    return [...classes, ...breaks].sort((a, b) => a.start.localeCompare(b.start));
  };

  const removeClass = async (/** @type {number} */ day, /** @type {import("@/lib/schedule.js").ScheduleEntry} */ entry) => {
    const slot = slotOf(day, entry.start_time.slice(0, 5));
    if (!slot) return;
    if (!(await confirmAction({ title: `Delete ${entry.subject ?? "this class"}?`, message: `This takes it off ${DAY_NAMES[day]}, ${timeRange(entry.start_time, entry.end_time)}.`, confirmLabel: "Delete" }))) return;
    try {
      await clearSlot(termId, sectionId, { slotId: slot.id, days: [day] });
      toast.success(`${entry.subject ?? "The class"} was taken off ${DAY_NAMES[day]}.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const removeBreak = async (/** @type {import("@/lib/schedule.js").TimeSlot} */ slot) => {
    const pattern = plotter.patterns.find(({ slots }) => slots.some(({ id }) => id === slot.id));
    if (!(await confirmAction({ title: "Delete this BREAK?", message: `${timeRange(slot.start_time, slot.end_time)} is the BREAK of every ${SHIFT_LABELS[/** @type {keyof typeof SHIFT_LABELS} */ (plotter.section.shift)] ?? ""} section on ${pattern?.name ?? "these days"}. It is taken off for all of them.`, confirmLabel: "Delete" }))) return;
    try {
      await changeRecord(`/time-slots/${slot.id}?with_classes=1`, "DELETE");
      toast.success("The BREAK was deleted.");
    } catch (error) {
      toast.error(error);
    }
  };

  /* ---------- Add Schedule: a class, a BREAK or an asynchronous class, on one day ---------- */

  /**
   * Add Schedule, or Edit (Dec 2, 2026) a class or a BREAK already there: the same form, filled in.
   * @param {number} day
   * @param {{ entry?: import("@/lib/schedule.js").ScheduleEntry, slot?: import("@/lib/schedule.js").TimeSlot } | null} [editing]
   */
  const addSchedule = async (day, editing = null) => {
    /** @type {import("@/api/teacher-loading.js").SectionLoading} */
    let data;
    try {
      data = await getSectionLoading(termId, sectionId);
    } catch (error) {
      toast.error(error);
      return;
    }
    const isShs = plotter.section.level === "SHS";
    // Junior High: Monday to Thursday share one bell schedule, so a class can go on all four at once.
    const canGroup = !isShs && day <= 4 && !editing;
    const oldEntry = editing?.entry ?? null;
    const oldBreak = editing?.slot ?? null;
    const state = {
      kind: /** @type {"session" | "break" | "async"} */ (oldBreak ? "break" : oldEntry?.is_async ? "async" : "session"),
      days: canGroup ? [1, 2, 3, 4] : [day],
      hoursOpen: false,
      subjectId: /** @type {number | null} */ (plotter.loading.find((item) => item.id === oldEntry?.section_subject_id)?.subject_id ?? null),
      teacherId: /** @type {number | null} */ (plotter.loading.find((item) => item.id === oldEntry?.section_subject_id)?.teacher_id ?? null),
      label: oldBreak?.label ?? "",
      // The section's classroom, or a laboratory for this class (Dec 4, 2026).
      roomId: /** @type {number | null} */ (oldEntry?.room_id ?? plotter.section.home_room_id),
    };
    const roomChoices = plotter.rooms
      .filter((room) => room.id === plotter.section.home_room_id || room.is_lab)
      .map((room) => ({ value: room.id, label: room.id === plotter.section.home_room_id ? `${room.label} (classroom)` : `${room.label}${room.room_name ? ` – ${room.room_name}` : ""}` }));
    // What is being edited is not in the way of its own new time.
    const others = { ...plotter, entries: plotter.entries.filter((entry) => entry !== oldEntry), patterns: plotter.patterns.map((pattern) => ({ ...pattern, slots: pattern.slots.filter((slot) => slot.id !== oldBreak?.id) })) };
    const daysText = () => (state.days.length > 1 ? "Monday – Thursday" : DAY_NAMES[state.days[0]]);
    // Priority subjects (like PE and HGP) come first.
    const subjects = [...data.rows.map((row) => ({ id: row.subject_id, name: row.subject, isPriority: row.is_priority, teacherId: row.teacher_id, teacher: row.teacher })), ...data.addable.map((item) => ({ id: item.id, name: item.name, isPriority: !!item.is_priority, teacherId: null, teacher: null }))].sort((a, b) => Number(b.isPriority) - Number(a.isPriority) || a.name.localeCompare(b.name));
    let teachers = data.teachers;
    const errorBox = h("div", { role: "alert", "aria-live": "assertive" });
    const fields = h("div", { class: "space-y-4" });
    const timeError = h("div", { "aria-live": "polite" });
    const submit = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "btn btn-primary" }, editing ? "Save changes" : "Submit"));
    /** Said as soon as the times are chosen: a time already used, cutting into a class hour, and so on. */
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let askTimer;
    let asked = 0;
    const sayProblem = (/** @type {string | null} */ problem) => {
      replace(timeError, problem ? h("p", { role: "alert", class: "rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" }, problem) : null);
      submit.disabled = !!problem;
    };
    const checkTime = () => {
      const times = { days: state.days, start: start.getValue(), end: end.getValue(), kind: state.kind };
      const subject = subjects.find((item) => item.id === state.subjectId)?.name ?? null;
      const chosen = teachers.find((teacher) => teacher.id === state.teacherId);
      const problem = addTimeProblem(others, times) ?? seniorHighProblem(others, { ...times, subject }) ?? classProblem(others, { ...times, subjectId: state.subjectId, subject, teacher: chosen ? { name: chosen.name, shift: chosen.shift } : null });
      sayProblem(problem);
      // Then the clashes with other sections (the same teacher or room at that time), asked from the server
      // while the form is filled in (Dec 4, 2026); nothing is saved.
      clearTimeout(askTimer);
      const roomId = state.kind === "session" ? state.roomId : null;
      if (!problem && times.start && times.end && state.kind !== "break" && (state.teacherId || roomId)) {
        const ask = ++asked;
        askTimer = setTimeout(async () => {
          const query = new URLSearchParams({ start_time: /** @type {string} */ (times.start), end_time: /** @type {string} */ (times.end) });
          for (const item of state.days) query.append("days[]", String(item));
          if (state.teacherId) query.set("teacher_id", String(state.teacherId));
          if (roomId) query.set("room_id", String(roomId));
          try {
            const { data } = /** @type {{ data: { message: string }[] }} */ (await api(`/terms/${termId}/sections/${sectionId}/check-time?${query}`));
            if (ask === asked && data.length) sayProblem(`This cannot be saved: ${data.map((conflict) => conflict.message).join(" ")} Choose another time${state.teacherId ? ", teacher" : ""}${roomId ? " or room" : ""}.`);
          } catch {
            // The server says it again on Submit.
          }
        }, 300);
      }
      return problem;
    };
    const was = oldEntry ?? oldBreak;
    const start = timePicker({ label: "Start Time", value: was ? was.start_time.slice(0, 5) : null, onChange: () => checkTime() });
    const end = timePicker({ label: "End Time", value: was ? was.end_time.slice(0, 5) : null, onChange: () => checkTime() });
    const showError = (/** @type {import("@/lib/dom.js").Child} */ message) => replace(errorBox, message ? h("div", { class: "rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" }, message) : null);

    // The class hours other sections of this session already use that day: tap one to fill the times.
    // Only the class hours of the chosen days' own bell schedule (Friday has its own), still free on all of them.
    const quickTimes = () => {
      const used = state.kind === "break" ? [] : (patternOf(state.days[0])?.slots ?? []).filter((slot) => !slot.is_break && (state.kind === "async") === !!slot.is_async && !plotter.entries.some((entry) => state.days.includes(entry.day) && entry.start_time >= slot.start_time && entry.start_time < slot.end_time));
      if (!used.length) return null;
      // Kept in one drop-down, closed until opened: tap one to use it, or type the times.
      const box = /** @type {HTMLDetailsElement} */ (
        h(
          "details",
          { class: "group rounded-lg border", open: state.hoursOpen, ontoggle: () => { state.hoursOpen = box.open; } },
          h("summary", { class: "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-medium" }, `Class hours already entered on ${daysText()} (${used.length})`, icon("chevron-down", "size-4 text-muted-foreground transition-transform group-open:rotate-180")),
          h("div", { class: "flex flex-wrap gap-2 border-t p-3" }, used.map((slot) => h("button", { type: "button", class: "min-h-11 rounded-full border px-3 text-sm hover:border-brand hover:text-brand", onclick: () => { start.setValue(slot.start_time.slice(0, 5)); end.setValue(slot.end_time.slice(0, 5)); checkTime(); } }, timeRange(slot.start_time, slot.end_time)))),
        )
      );
      return box;
    };
    const resetTimes = () =>
      h("div", { class: "flex justify-end" }, h("button", { type: "button", class: "btn btn-quiet", onclick: () => { start.setValue(null); end.setValue(null); checkTime(); } }, icon("eraser"), "Reset class hours"));
    const dayChoice = () =>
      canGroup
        ? h("div", { class: "space-y-1" }, h("p", { class: "field-label" }, "Days"), h("div", { role: "group", "aria-label": "Days", class: "grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1" }, [[[1, 2, 3, 4], "Monday – Thursday"], [[day], `${DAY_NAMES[day]} only`]].map(([days, label]) => {
            const isOn = state.days.length === /** @type {number[]} */ (days).length;
            return h("button", { type: "button", "aria-pressed": String(isOn), class: `btn ${isOn ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => { state.days = /** @type {number[]} */ (days); drawFields(); } }, /** @type {string} */ (label));
          })), h("p", { class: "field-help" }, "Monday to Thursday have the same class times. Friday is added on its own."))
        : null;

    const subjectField = () =>
      searchableSelect({
        label: "Subject",
        placeholder: "Select a subject",
        value: state.subjectId,
        options: subjects.map((subject) => ({ value: subject.id, label: subject.name, hint: [subject.isPriority ? "Priority" : null, subject.teacher ? `Teacher: ${subject.teacher}` : null].filter(Boolean).join(" · ") || undefined })),
        onChange: (value) => {
          state.subjectId = Number(value);
          state.teacherId = subjects.find((subject) => subject.id === state.subjectId)?.teacherId ?? state.teacherId;
          drawFields();
        },
      });
    const teacherField = () => {
      const subject = subjects.find((item) => item.id === state.subjectId);
      const select = searchableSelect({
        label: "Teacher",
        placeholder: "Select a teacher",
        value: state.teacherId,
        options: teachers.map((teacher) => {
          const isFull = teacher.assigned >= teacher.limit && teacher.id !== subject?.teacherId;
          return { value: teacher.id, label: teacher.name, hint: teacherHint(teacher, isFull), disabled: isFull };
        }),
        help: subject?.teacherId && state.teacherId !== subject.teacherId ? `${subject.name} is taught by ${subject.teacher}. Choosing another teacher changes it for all of its classes in this section.` : undefined,
        onChange: (value) => { state.teacherId = Number(value); drawFields(); },
        create: {
          label: (typed) => `Add new teacher "${typed}"`,
          run: async (typed) => {
            const parts = typed.trim().split(/\s+/);
            if (parts.length < 2) {
              toast.error("Type the first and last name of the new teacher.");
              return;
            }
            try {
              const teacher = await quickAddTeacher({ first_name: parts.slice(0, -1).join(" "), last_name: parts[parts.length - 1] });
              teachers = [...teachers, { id: teacher.id, name: teacher.name, shift: "AM", assigned: 0, limit: 5 }];
              state.teacherId = teacher.id;
              toast.success(`${teacher.name} was added. Complete their record later on the Teachers page.`);
              drawFields();
            } catch (error) {
              toast.error(error);
            }
          },
        },
      });
      return select;
    };

    const labelInput = /** @type {HTMLInputElement} */ (h("input", { id: "break-label", class: "input", placeholder: "e.g. Recess, Lunch break", value: state.label, oninput: () => { state.label = labelInput.value; } }));
    const drawFields = () => {
      replace(
        fields,
        dayChoice(),
        state.kind === "break" ? h("div", { class: "space-y-1" }, h("label", { class: "field-label", htmlFor: "break-label" }, "Label ", h("span", { class: "font-normal text-muted-foreground" }, "(optional)")), labelInput, h("p", { class: "field-help" }, "It shows as BREAK on the timetable.")) : null,
        h("div", { class: "grid gap-4 sm:grid-cols-2" }, start, end),
        resetTimes(),
        timeError,
        quickTimes(),
        state.kind === "break" ? null : [subjectField(), teacherField()],
        state.kind === "session"
          ? searchableSelect({ label: "Room", placeholder: "Choose the room", value: state.roomId, options: roomChoices, help: "The section's classroom, or a laboratory (like the Computer Laboratory) for this class.", onChange: (value) => { state.roomId = Number(value); checkTime(); } })
          : null,
        state.kind === "async" ? h("p", { class: "field-help" }, "An asynchronous class needs no room.") : null,
      );
      checkTime();
    };

    // Editing keeps the kind: a BREAK stays a BREAK, a class stays a class.
    const tabs = /** @type {const} */ ([["session", "Session"], ["break", "Break Time"], ...(isShs ? /** @type {const} */ ([["async", "Asynchronous"]]) : [])]).filter(([kind]) => (oldBreak ? kind === "break" : oldEntry ? kind !== "break" : true));
    const tabBar = h("div", { role: "tablist", "aria-label": "What to add", class: `grid gap-1 rounded-xl bg-surface-muted p-1 ${["grid-cols-1", "grid-cols-1", "grid-cols-2", "grid-cols-3"][tabs.length]}` });
    const drawTabs = () => replace(tabBar, tabs.map(([kind, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(state.kind === kind), class: `btn ${state.kind === kind ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => { state.kind = kind; showError(null); drawTabs(); drawFields(); } }, label)));

    const save = async () => {
      showError(null);
      const from = start.getValue();
      const to = end.getValue();
      if (!from && !to) return showError("Choose the start time and the end time: the hour, the minutes, and AM or PM.");
      if (!from) return showError("Choose the start time: the hour and the minutes.");
      if (!to) return showError("Choose the end time: the hour and the minutes.");
      if (checkTime()) return;
      if (state.kind !== "break" && !state.subjectId) return showError(subjects.length ? "Choose the subject of this class." : "There are no subjects yet. Add them on the Subjects page first.");
      if (state.kind !== "break" && !state.teacherId) return showError(`Choose the teacher of ${subjects.find((item) => item.id === state.subjectId)?.name ?? "this subject"}.`);
      if (state.kind === "session" && !state.roomId) return showError(roomChoices.length ? "Choose the room of this class: the section's classroom or a laboratory." : "This section has no classroom yet. Put it in a room in step 1 first.");
      setBusy(submit, true, "Saving...");
      try {
        if (oldBreak) {
          // A BREAK belongs to the session's class hours: every section of the session gets the new time.
          await changeRecord(`/time-slots/${oldBreak.id}`, "PUT", { is_break: true, label: state.label.trim() || "BREAK", start_time: from, end_time: to });
          toast.success(`The BREAK is now ${timeRange(from, to)}.`);
        } else if (state.kind === "break") {
          await resolvePeriod(termId, sectionId, { days: state.days, start_time: from, end_time: to, is_break: true, label: state.label.trim() || "BREAK" });
          toast.success(`A BREAK was added on ${daysText()}, ${timeRange(from, to)}.`);
        } else {
          // A new time: the old class comes off first (it would clash with itself), and goes back if the new one is refused.
          const oldSlot = oldEntry ? slotOf(day, oldEntry.start_time.slice(0, 5)) : undefined;
          const isMoved = !!oldEntry && (oldEntry.start_time.slice(0, 5) !== from || oldEntry.end_time.slice(0, 5) !== to);
          if (isMoved && oldSlot) await clearSlot(termId, sectionId, { slotId: oldSlot.id, days: [day] });
          try {
          const subject = subjects.find((item) => item.id === state.subjectId);
          if (subject?.teacherId !== state.teacherId) await assignTeacher(termId, sectionId, Number(state.subjectId), state.teacherId);
          const loadingId = (await getPlotter(termId, sectionId)).loading.find((item) => item.subject_id === state.subjectId)?.id;
          if (!loadingId) throw new Error("This subject could not be given to the section.");
          const slots = await resolvePeriod(termId, sectionId, { days: state.days, start_time: from, end_time: to, is_async: state.kind === "async" });
          // shortcut: a new class time stays in the session's class hours when the class itself is refused; it is reused next time.
          // The days are placed together per class hour (one, unless older data gave the days separate bell schedules).
          /** @type {Map<number, number[]>} */
          const bySlot = new Map();
          for (const item of state.days) bySlot.set(slots[String(item)], [...(bySlot.get(slots[String(item)]) ?? []), item]);
          for (const [slotId, days] of bySlot) await assignSlot(termId, sectionId, { slotId, section_subject_id: loadingId, room_id: state.kind === "async" ? null : state.roomId, days });
          toast.success(`${subject?.name} was ${oldEntry ? "saved" : "added"} on ${daysText()}, ${timeRange(from, to)}.`);
          } catch (error) {
            if (isMoved && oldSlot && oldEntry?.section_subject_id) await assignSlot(termId, sectionId, { slotId: oldSlot.id, section_subject_id: oldEntry.section_subject_id, room_id: oldEntry.room_id, days: [day] }).catch(() => undefined);
            throw error;
          }
        }
        close();
      } catch (error) {
        const details = conflictDetailsOf(error);
        showError(details ? h("div", { class: "space-y-1" }, h("p", { class: "font-semibold" }, "This cannot be saved: it conflicts."), h("ul", { class: "list-disc pl-5" }, details.conflicts.map((conflict) => h("li", null, conflict.message)))) : errorMessage(error));
        setBusy(submit, false);
      }
    };
    submit.onclick = save;

    const { close } = openDialog({
      title: oldBreak ? `Edit the BREAK on ${DAY_NAMES[day]}` : oldEntry ? `Edit ${oldEntry.subject ?? "the class"} on ${DAY_NAMES[day]}` : canGroup ? "Add Schedule" : `Add Schedule for ${DAY_NAMES[day]}`,
      description: oldBreak ? "The BREAK is shared by every section of this session on these days." : editing ? "Change what you need, then save." : "Fill out all the required fields to add a schedule.",
      body: h("div", { class: "space-y-4" }, tabBar, errorBox, fields),
      footer: [h("button", { type: "button", class: "btn btn-outline", onclick: () => close() }, "Close"), submit],
    });
    drawTabs();
    drawFields();
  };

  /* ---------- The page ---------- */

  const dayCard = (/** @type {number} */ day) => {
    const rows = rowsOf(day);
    const count = rows.filter((row) => row.kind === "class").length;
    const isOpen = ui.open.has(day);
    const words = (ui.search[day] ?? "").trim().toLowerCase();
    const shown = rows.filter((row) => !words || (row.kind === "class" ? `${row.entry.subject ?? ""} ${row.entry.teacher ?? ""} ${row.entry.room ?? ""}` : "break").toLowerCase().includes(words));
    const search = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Search...", "aria-label": `Search ${DAY_NAMES[day]}`, value: ui.search[day] ?? "", oninput: onSearch((value) => { ui.search[day] = value; draw(); }) }));
    return h(
      "section",
      { class: "card overflow-hidden", "aria-label": DAY_NAMES[day] },
      h(
        "button",
        { type: "button", class: `flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left ${isOpen ? "bg-surface-muted" : "hover:bg-surface-muted"}`, "aria-expanded": String(isOpen), onclick: () => { if (isOpen) ui.open.delete(day); else ui.open.add(day); draw(); } },
        h("span", { class: "grid size-11 shrink-0 place-items-center rounded-lg bg-brand text-lg font-bold text-white", "aria-hidden": "true" }, DAY_NAMES[day].slice(0, day === 4 ? 2 : 1)),
        h("span", { class: "min-w-0 flex-1" }, h("span", { class: "block text-lg font-medium" }, DAY_NAMES[day]), h("span", { class: "block text-small text-muted-foreground" }, `${count} ${count === 1 ? "subject" : "subjects"}`)),
        icon("chevron-down", `size-5 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`),
      ),
      isOpen
        ? h(
            "div",
            { class: "space-y-3 border-t p-4" },
            h(
              "div",
              { class: "flex flex-wrap items-center justify-between gap-3" },
              h("div", { class: "relative min-w-0 flex-1 sm:max-w-xs" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), search),
              plotter.can_edit ? h("button", { type: "button", class: "btn btn-primary", onclick: () => addSchedule(day) }, icon("plus"), "Add Schedule") : null,
            ),
            shown.length === 0
              ? h("p", { class: "rounded-lg bg-surface-muted p-4 text-center text-sm text-muted-foreground" }, rows.length ? "Nothing matches." : "No classes yet. Press Add Schedule.")
              : h(
                  "ul",
                  { class: "divide-y" },
                  shown.map((row) =>
                    h(
                      "li",
                      { class: `flex flex-wrap items-center gap-x-5 gap-y-2 py-3 ${row.kind === "break" ? "rounded-lg bg-amber-50 px-3 dark:bg-amber-950/40" : ""}` },
                      h("div", { class: "w-28 shrink-0" }, h("span", { class: "inline-flex rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium" }, lengthText(minutesBetween(row.start, row.end))), h("span", { class: "block font-semibold tabular-nums" }, formatTime(row.start)), h("span", { class: "block text-xs tabular-nums text-muted-foreground" }, `to ${formatTime(row.end)}`)),
                      row.kind === "break"
                        ? h("p", { class: "min-w-0 flex-1 font-semibold uppercase tracking-[0.2em] text-amber-900 dark:text-amber-100" }, "BREAK")
                        : h(
                            "div",
                            { class: "min-w-0 flex-1" },
                            h("p", { class: "flex flex-wrap items-center gap-2" }, h("span", { class: "font-semibold" }, row.entry.subject ?? "Activity"), row.entry.room ? h("span", { class: "badge bg-brand text-white" }, row.entry.room) : h("span", { class: "badge bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100" }, "Asynchronous")),
                            h("p", { class: "text-sm text-muted-foreground" }, row.entry.teacher ?? "No teacher yet"),
                          ),
                      plotter.can_edit
                        ? h("div", { class: "flex gap-2" },
                            h("button", { type: "button", class: "btn btn-outline", "aria-label": `Edit ${row.kind === "break" ? "the BREAK" : row.entry.subject ?? "class"} at ${formatTime(row.start)}`, onclick: () => addSchedule(day, row.kind === "break" ? { slot: row.slot } : { entry: row.entry }) }, icon("pencil"), "Edit"),
                            h("button", { type: "button", class: "btn btn-outline", "aria-label": `Delete ${row.kind === "break" ? "the BREAK" : row.entry.subject ?? "class"} at ${formatTime(row.start)}`, onclick: () => (row.kind === "break" ? removeBreak(row.slot) : removeClass(day, row.entry)) }, icon("trash"), "Delete"))
                        : null,
                    ),
                  ),
                ),
          )
        : null,
    );
  };

  /** The problems of step 2, each straight to the point with how to fix it (Dec 4, 2026). */
  const showProblems = () => {
    const items = [
      ...(plotter.entries.some(hasSubject) ? [] : [{ message: "There are no classes yet.", fix: "Open a day, then press Add Schedule." }]),
      ...plotter.flags.map((flag) => ({ message: flag.message, fix: FLAG_FIXES[flag.type]?.text ?? null })),
    ];
    const { close } = openDialog({
      title: `${items.length} ${items.length === 1 ? "problem" : "problems"} to fix`,
      description: "Fix each one here in step 2. The timetable opens once nothing is left.",
      body: h("ol", { class: "space-y-3" }, items.map((item, index) => h("li", { class: "rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm" }, h("p", { class: "font-semibold text-danger" }, `${index + 1}. ${item.message}`), item.fix ? h("p", { class: "mt-1" }, h("span", { class: "font-medium" }, "How to fix: "), item.fix) : null))),
      footer: h("button", { type: "button", class: "btn btn-primary", onclick: () => close() }, "OK"),
    });
  };

  const draw = () => {
    const { section, status } = plotter;
    const problems = stepTwoProblems(plotter);
    const subjectNames = [...new Set(plotter.entries.filter(hasSubject).map((entry) => entry.subject))];
    const room = plotter.rooms.find(({ id }) => id === section.home_room_id);
    replace(
      container,
      h(
        "div",
        { class: "space-y-5 p-4 sm:p-6" },
        h("nav", { "aria-label": "Breadcrumb", class: "flex flex-wrap items-center gap-1 text-sm text-muted-foreground" }, h("a", { href: "/plotter", class: "inline-flex min-h-11 items-center px-1 hover:text-brand" }, "Schedule Plotter"), " · ", h("span", { class: "text-brand", "aria-current": "page" }, section.label)),
        plotterSteps(2, sectionId, { canOpenStep3: problems.length === 0 }),
        h(
          "header",
          { class: "space-y-3 border-b pb-4" },
          h("div", { class: "flex flex-wrap items-start gap-4" },
            h("span", { class: "grid size-14 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand", "aria-hidden": "true" }, icon("table", "size-7")),
            h("div", { class: "min-w-0 flex-1" },
              h("h1", { class: "flex flex-wrap items-center gap-2 text-2xl font-bold text-accent" }, section.label, h("span", { class: `badge ${STATUS_COLORS[status]}` }, STATUS_LABELS[status])),
              h("p", { class: "text-sm text-muted-foreground" }, [`Grade ${section.grade}`, SHIFT_LABELS[/** @type {keyof typeof SHIFT_LABELS} */ (section.shift)], room ? room.label : "No classroom yet", section.adviser ? `Adviser: ${section.adviser}` : null].filter(Boolean).join(" · ")),
            ),
          ),
          h("p", { class: "flex flex-wrap items-center gap-2 text-sm" }, h("span", { class: "text-muted-foreground" }, "Subjects:"), subjectNames.length ? subjectNames.map((name) => h("span", { class: "rounded-full bg-surface-muted px-3 py-1 font-medium" }, name)) : h("span", { class: "text-muted-foreground" }, "none yet")),
        ),
        !section.home_room_id ? h("div", { role: "alert", class: "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" }, h("p", null, "This section has no classroom yet. Its classes need one."), h("a", { href: "/plotter", class: "btn btn-outline" }, icon("building"), "Put it in a room (step 1)")) : null,
        statusNotices(plotter, { removed: [], reviseButton: () => h("span") }),
        h(
          "div",
          { class: "flex flex-wrap items-end justify-between gap-3" },
          h("div", null, h("h2", { class: "flex flex-wrap items-center gap-2 text-xl font-semibold" }, "Section's Daily Schedule", h("span", { class: "rounded-full bg-surface-muted px-3 py-0.5 text-sm font-medium" }, `${new Date(`${term.start_date}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} – ${new Date(`${term.end_date}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })}`)), h("p", { class: "text-sm text-muted-foreground" }, "Add each class time with its subject and teacher, day by day. Conflicts are said right away.")),
          terms.length > 1 ? h("div", { role: "tablist", "aria-label": term.school_year.term_label, class: "flex gap-1 rounded-xl bg-surface-muted p-1" }, terms.map((item) => h("button", { type: "button", role: "tab", "aria-selected": String(item.id === termId), class: `btn ${item.id === termId ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => { if (item.id !== termId) selectTerm(item.id); } }, item.name))) : null,
        ),
        flagsPanel(plotter, {}),
        h("div", { class: "space-y-3" }, [1, 2, 3, 4, 5].map(dayCard)),
        h(
          "div",
          { class: "sticky bottom-0 z-20 -mx-4 flex flex-col gap-2 border-t bg-surface/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:flex-row sm:items-center sm:justify-between sm:px-6" },
          // A short line and View (Dec 4, 2026): the problems open in a list, each with how to fix it.
          problems.length
            ? h("div", { class: "flex flex-wrap items-center gap-3" }, h("p", { role: "alert", class: "text-sm font-medium text-danger" }, `${problems.length} ${problems.length === 1 ? "problem" : "problems"} to fix before the timetable.`), h("button", { type: "button", class: "btn btn-outline", onclick: showProblems }, icon("alert"), "View"))
            : h("p", { class: "text-sm text-success" }, "No errors. Check that every day is complete, then go on."),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              disabled: problems.length > 0,
              onclick: async () => {
                const isSure = await confirmAction({ title: "Is the schedule complete?", message: `Check that every class of ${section.label} is in, Monday to Friday. The timetable is made from it in step 3.`, confirmLabel: "Yes, it is complete" });
                if (isSure) navigate(`/plotter/sections/${sectionId}/timetable`);
              },
            },
            icon("arrow-right"),
            "Next: Timetable",
          ),
        ),
      ),
    );
  };

  const stop = watch(plotterKey(termId, sectionId), async () => {
    try {
      plotter = await getPlotter(termId, sectionId);
      draw();
    } catch (error) {
      toast.error(error);
    }
  });
  draw();
  return stop;
}
