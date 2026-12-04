// @ts-check
/**
 * Subjects of this school year, names only (beneficiary review, Nov 21, 2026: no grade and no typed
 * minutes), as a list with Junior High / Senior High buttons and a search (team decision, Nov 29,
 * 2026; the Class Hours tab was removed). The Senior High details (term, track, type) are the
 * Admin's only. Subjects are given to a section in step 2 of the Schedule Plotter.
 * Subjects belong to one school year, so a new curriculum never changes past schedules.
 */
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { confirmAction } from "@/components/dialog.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { toast } from "@/components/toast.js";
import { errorMessage } from "@/api/client.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { watch } from "@/state/cache.js";
import { session } from "@/state/session.js";
import { termState } from "@/state/term.js";
import { dataList } from "@/components/data-list.js";
import { setupGate } from "@/components/setup-gate.js";

/** The mode of learning of a subject (Nov 30, 2026). */
const MODES = { F2F: "Face to face", ASYNC: "Asynchronous", BOTH: "Both" };

/**
 * The Description example for the levels the user schedules (Dec 4, 2026).
 * @param {Set<string>} levels
 */
export function descriptionHelp(levels) {
  if (levels.has("JHS") && levels.has("SHS")) return "JHS: like Math 7. SHS: like Core 11.";
  return levels.has("SHS") ? "Like Core 11 or Effective Communication 11." : "Like Math 7 or Science 8.";
}

/** @type {import("@/router.js").RenderPage} */
export async function render(container) {
  const year = termState.term?.school_year;
  if (!year) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "Start a school year first, on the School Years page." })));
    return;
  }
  const ui = { search: "", term: "", level: "" };
  const content = h("div", { class: "space-y-5" }, skeletonList(4));
  /** @type {any} */
  let options = { grade_levels: [], tracks: [], terms: [] };

  const termName = (/** @type {number | null} */ termNo) => (termNo === null ? `Every ${year.term_label.toLowerCase()}` : options.terms.find((/** @type {any} */ term) => term.term_no === termNo)?.name ?? `${year.term_label} ${termNo}`);
  /** "Offered for" (Dec 3, 2026): every term, one term, or not offered this school year. @param {any} subject */
  const offeredFor = (subject) => (subject.is_active ? termName(subject.term_no) : "Not offered");
  const gradeLabel = (/** @type {any} */ subject) => (subject.grade ? `Grade ${subject.grade}` : "Any grade");

  const gate = await setupGate("subjects");
  const subjectForm = async (/** @type {any} */ subject = null) => {
    if (!subject && !gate.ready) return;
    // The choices are loaded first, so a quick tap never opens an empty form.
    options = await getRecords(`/school-years/${year.id}/subject-options`);
    const others = (await getRecords(`/school-years/${year.id}/subjects`)).filter((/** @type {any} */ item) => item.id !== subject?.id);
    const grades = options.grade_levels.map((/** @type {any} */ grade) => ({ value: grade.id, label: `Grade ${grade.grade} (${grade.level === "SHS" ? "Senior High" : "Junior High"})` }));
    const levelOf = (/** @type {any} */ gradeId) => options.grade_levels.find((/** @type {any} */ grade) => String(grade.id) === String(gradeId))?.level;
    /** A name is entered once per grade level (Dec 3, 2026), whatever its term or track: said while typing. */
    const repeatOf = (/** @type {string} */ name, /** @type {Record<string, any>} */ values) => {
      const key = (name ?? "").trim().toLowerCase();
      if (!key || !values.grade_level_id) return undefined;
      return others.find((/** @type {any} */ item) => item.name.trim().toLowerCase() === key && (item.grade_level_id === null || String(item.grade_level_id) === String(values.grade_level_id)) && (!item.level || item.level === levelOf(values.grade_level_id)));
    };
    const offeredChoices = [{ value: "all", label: `Every ${year.term_label.toLowerCase()}` }, ...options.terms.map((/** @type {any} */ term) => ({ value: String(term.term_no), label: term.name })), { value: "none", label: "Not offered this school year" }]
      // Once it has teacher loading, its term stays; it can still be marked not offered.
      .filter((choice) => !subject?.locked_reason || choice.value === "none" || choice.value === (subject.term_no === null ? "all" : String(subject.term_no)));
    openFormDialog({
      title: subject ? `Edit ${subject.name}` : "Add a subject",
      description: subject?.locked_reason ? `${subject.locked_reason} Its time of the year and track can no longer change.` : `For S.Y. ${year.name}. Just the subject: it is given to each section in the Schedule Plotter. The minutes are counted from the schedule.`,
      fields: [
        { name: "name", label: "Subject Name", required: true, value: subject?.name ?? "", help: "Like Mathematics or Filipino.", check: (value, values) => (repeatOf(value, values) ? `${value.trim()} is already a ${grades.find((/** @type {any} */ grade) => String(grade.value) === String(values.grade_level_id))?.label.replace(/ \(.*/, "")} subject this school year.` : value.trim().length > 100 ? "Use at most 100 characters." : null) },
        // A description, not a code (Dec 3, 2026): Senior High subjects have no real code.
        // An example of the user's own level (Dec 4, 2026): Junior High, Senior High, or both for the Admin.
        { name: "code", label: "Description", value: subject?.code ?? "", help: descriptionHelp(new Set(options.grade_levels.map((/** @type {any} */ grade) => grade.level))), check: (value) => (value.trim().length > 100 ? "Use at most 100 characters." : null) },
        { name: "grade_level_id", label: "Grade Level", type: /** @type {const} */ ("select"), required: true, value: subject?.grade_level_id ?? "", disabled: !!subject?.locked_reason && subject.grade_level_id !== null, help: "The grade this subject is for. Its department (Junior High or Senior High) follows.", options: grades },
        { name: "offered", label: "Offered for", type: /** @type {const} */ ("select"), required: true, value: subject ? (subject.is_active ? (subject.term_no === null ? "all" : String(subject.term_no)) : "none") : "all", help: `Every ${year.term_label.toLowerCase()}, one ${year.term_label.toLowerCase()} only, or not offered this school year.`, options: offeredChoices },
        { name: "learning_mode", label: "Mode of learning", type: "select", required: true, value: subject?.learning_mode ?? "F2F", options: Object.entries(MODES).map(([value, label]) => ({ value, label })) },
        { name: "is_priority", label: "Priority (placed first, like Homeroom Guidance (HGP), or PE when it is offered)", type: "checkbox", value: subject?.is_priority ?? false },
      ],
      submitLabel: subject ? "Save changes" : "Add subject",
      onSubmit: async (values) => {
        // No minutes (beneficiary review, Nov 21, 2026): they are counted from the schedule.
        const body = {
          grade_level_id: Number(values.grade_level_id),
          level: levelOf(values.grade_level_id),
          track_id: subject?.track_id ?? null,
          term_no: values.offered === "all" || values.offered === "none" ? (values.offered === "none" ? (subject?.term_no ?? null) : null) : Number(values.offered),
          code: values.code.trim() || null,
          name: values.name.trim(),
          subject_type: subject?.subject_type ?? "core",
          learning_mode: values.learning_mode,
          is_priority: values.is_priority,
          is_active: values.offered !== "none",
        };
        await changeRecord(subject ? `/subjects/${subject.id}` : `/school-years/${year.id}/subjects`, subject ? "PUT" : "POST", body);
        return `${body.name} was ${subject ? "saved" : "added"}.`;
      },
      remove: subject ? { label: "Delete this subject", message: deleteMessage(subject), blockedReason: subject.delete_blocked_reason, run: async () => { await changeRecord(subjectDeleteUrl(subject), "DELETE"); return `${subject.name} was deleted.`; } } : undefined,
    });
  };

  /**
   * What deleting says: a subject with teacher loading but no class on a schedule goes with its
   * loading, said in the confirmation (Nov 22, 2026).
   * @param {any} subject
   */
  const deleteMessage = (subject) =>
    subject.loading_count > 0
      ? `It is taken out of S.Y. ${year.name}, and its teacher loading in ${subject.loading_count} ${subject.loading_count === 1 ? "section" : "sections"} is removed too. No class is on a schedule yet, so nothing else is lost.`
      : `It is taken out of S.Y. ${year.name}.`;
  const subjectDeleteUrl = (/** @type {any} */ subject) => `/subjects/${subject.id}${subject.loading_count > 0 ? "?with_loading=1" : ""}`;

  /** Delete straight from the list (a subject already on a schedule stays, and says why). */
  const deleteSubject = async (/** @type {any} */ subject) => {
    if (subject.delete_blocked_reason) {
      toast.error(`${subject.name} cannot be deleted: ${subject.delete_blocked_reason} Remove its classes first, or mark it as not offered.`);
      return;
    }
    if (!(await confirmAction({ title: `Delete ${subject.name}?`, message: deleteMessage(subject), confirmLabel: "Yes, delete" }))) return;
    try {
      await changeRecord(subjectDeleteUrl(subject), "DELETE");
      toast.success(`${subject.name} was deleted.`);
    } catch (error) {
      toast.error(error);
    }
  };

  // Senior High tracks, shared by every school year. Only the Admin deletes one, and only when no
  // section or subject uses it (the server says which).
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Name, description, grade or track", "aria-label": "Search subjects", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "book", title: "Subjects", description: `The subjects of S.Y. ${year.name}. They are given to each section in the Schedule Plotter.`, crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Subjects" }], actions: [h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => subjectForm() }, icon("plus"), "Add subject")] }),
      gate.notice,
      content,
    ),
  );

  /**
   * The subjects as a list: name, code, department and status, with Edit and Delete (Nov 29, 2026).
   * @param {any[]} subjects
   */
  const subjectCards = (subjects) =>
    h(
      "section",
      { "aria-label": "Subjects", class: "space-y-3" },
      h("p", { class: "text-sm text-muted-foreground", "aria-live": "polite" }, `${subjects.length} ${subjects.length === 1 ? "subject" : "subjects"} in S.Y. ${year.name}`),
      dataList({
        label: "Subjects",
        items: subjects,
        columns: [
          { label: "Subject", primary: true, cell: (subject) => h("span", { class: "font-semibold" }, subject.name) },
          { label: "Description", cell: (subject) => subject.code ?? "–" },
          { label: "Grade", cell: gradeLabel },
          { label: "Department", cell: (subject) => h("span", { class: `badge ${subject.level === "SHS" ? "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100" : subject.level === "JHS" ? "bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100" : "bg-surface-muted text-muted-foreground"}` }, subject.level === "SHS" ? "Senior High" : subject.level === "JHS" ? "Junior High" : "Both") },
          { label: "Mode of learning", cell: (subject) => MODES[/** @type {keyof typeof MODES} */ (subject.learning_mode)] ?? "Face to face" },
          { label: "Offered for", cell: (subject) => h("span", { class: "flex flex-wrap gap-1" }, h("span", { class: `badge ${subject.is_active ? "bg-success/10 text-success" : "bg-surface-muted text-muted-foreground"}` }, offeredFor(subject)), subject.is_priority ? h("span", { class: "badge bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100" }, "Priority") : null) },
        ],
        actions: (subject) => [
          h("button", { type: "button", class: "btn btn-quiet size-11 p-0", "aria-label": `Edit ${subject.name}`, title: "Edit", onclick: () => subjectForm(subject) }, icon("pencil", "size-4")),
          h("button", { type: "button", class: "btn btn-quiet size-11 p-0 text-danger", "aria-label": `Delete ${subject.name}`, title: subject.delete_blocked_reason ? "It is on a schedule, so it stays" : "Delete", onclick: () => deleteSubject(subject) }, icon("trash", "size-4")),
        ],
      }),
    );

  const draw = async () => {
    try {
      const subjects = await getRecords(`/school-years/${year.id}/subjects`);
      options = await getRecords(`/school-years/${year.id}/subject-options`);
      const words = ui.search.trim().toLowerCase();
      const shown = subjects.filter((/** @type {any} */ subject) => (ui.term === "" || String(subject.term_no ?? "year") === ui.term) && (!ui.level || !subject.level || subject.level === ui.level) && (!words || `${subject.name} ${subject.code ?? ""} ${gradeLabel(subject)} ${subject.track ?? ""}`.toLowerCase().includes(words)));
      const levelButton = (/** @type {string} */ value, /** @type {string} */ label) => h("button", { type: "button", "aria-pressed": String(ui.level === value), class: `btn border ${ui.level === value ? "border-brand bg-brand text-white" : "bg-surface"}`, onclick: () => { ui.level = value; draw(); } }, label);

      replace(
        content,
        h(
          "div",
          { class: "card flex flex-col gap-3 p-3 lg:flex-row lg:items-end lg:justify-between" },
          h("div", { role: "group", "aria-label": "Department", class: "flex flex-wrap gap-2" }, levelButton("", "All"), levelButton("JHS", "Junior High"), levelButton("SHS", "Senior High")),
          h("div", { class: "relative min-w-0 lg:w-80" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), searchInput),
          h("div", { class: "lg:w-56" }, searchableSelect({ label: "Offered for", placeholder: `Every ${year.term_label.toLowerCase()} or one`, value: ui.term, options: [{ value: "year", label: `Every ${year.term_label.toLowerCase()}` }, ...options.terms.map((/** @type {any} */ term) => ({ value: String(term.term_no), label: term.name }))], onChange: (value) => { ui.term = String(value); draw(); } })),
          // With "Any time" gone (Nov 30, 2026), this shows every subject again.
          !ui.term ? null : h("button", { type: "button", class: "btn btn-outline", onclick: () => { ui.term = ""; draw(); } }, icon("x"), "Clear filter"),
        ),
        subjects.length === 0
          ? emptyState({ title: "No subjects yet", text: `Add the subjects of S.Y. ${year.name}: just their names. They are given to each section in the Schedule Plotter.`, action: h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => subjectForm() }, icon("plus"), "Add subject") })
          : shown.length === 0
            ? noMatches({
                noun: "subject",
                search: ui.search,
                filters: [ui.level === "JHS" ? "Junior High" : ui.level === "SHS" ? "Senior High" : null, ui.term === "year" ? termName(null) : ui.term ? termName(Number(ui.term)) : null],
                onClear: () => {
                  Object.assign(ui, { search: "", term: "", level: "" });
                  searchInput.value = "";
                  draw();
                },
              })
            : subjectCards(shown),
      );
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };

  const stop = watch(["records"], draw);
  await draw();
  return stop;
}
