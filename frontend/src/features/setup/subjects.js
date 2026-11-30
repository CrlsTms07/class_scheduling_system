// @ts-check
/**
 * Subjects of this school year, names only (beneficiary review, Nov 21, 2026: no grade and no typed
 * minutes), as a list with Junior High / Senior High buttons and a search (team decision, Nov 29,
 * 2026; the Class Hours tab was removed). The Senior High details (term, track, type) are the
 * Admin's only. Subjects are given to a section in step 2 of the Schedule Plotter.
 * Subjects belong to one school year, so a new curriculum never changes past schedules.
 */
import { h, replace } from "@/lib/dom.js";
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

/** The mode of learning of a subject (Nov 30, 2026). */
const MODES = { F2F: "Face to face", ASYNC: "Asynchronous", BOTH: "Both" };

/** @type {import("@/router.js").RenderPage} */
export async function render(container) {
  const year = termState.term?.school_year;
  if (!year) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "Start a school year first, on the School Years page." })));
    return;
  }
  const isAdmin = session.user?.role === "super_admin";
  const ui = { search: "", term: "", level: "" };
  const content = h("div", { class: "space-y-5" }, skeletonList(4));
  /** @type {any} */
  let options = { grade_levels: [], tracks: [], terms: [] };

  const termName = (/** @type {number | null} */ termNo) => (termNo === null ? "Whole year" : options.terms.find((/** @type {any} */ term) => term.term_no === termNo)?.name ?? `${year.term_label} ${termNo}`);

  const subjectForm = async (/** @type {any} */ subject = null) => {
    // The choices are loaded first, so a quick tap never opens an empty form.
    options = await getRecords(`/school-years/${year.id}/subject-options`);
    const others = (await getRecords(`/school-years/${year.id}/subjects`)).filter((/** @type {any} */ item) => item.id !== subject?.id);
    /** The same name for the same time of the year and track is a repeat: said while typing. */
    const repeatOf = (/** @type {string} */ name, /** @type {Record<string, any>} */ values) => {
      const key = (name ?? "").trim().toLowerCase();
      const termNo = isAdmin ? (values.term_no === "year" ? null : Number(values.term_no)) : null;
      const trackId = subject?.track_id ?? null;
      return key ? others.find((/** @type {any} */ item) => item.name.trim().toLowerCase() === key && item.term_no === termNo && (item.track_id ?? null) === trackId && (!isAdmin || !item.level || !values.level || item.level === values.level)) : undefined;
    };
    openFormDialog({
      title: subject ? `Edit ${subject.name}` : "Add a subject",
      description: subject?.locked_reason ? `${subject.locked_reason} Its time of the year and track can no longer change.` : `For S.Y. ${year.name}. Just the subject: it is given to each section in the Schedule Plotter. The minutes are counted from the schedule.`,
      fields: [
        { name: "name", label: "Subject Name", required: true, value: subject?.name ?? "", help: "Like Mathematics or Filipino.", check: (value, values) => (/home\s*room|^hgp$/i.test(value.trim()) && value.trim().toLowerCase() !== (subject?.name ?? "").toLowerCase() ? "This subject is made in the Schedule Plotter." : repeatOf(value, values) ? `${value.trim()} is already in the list.` : value.trim().length > 100 ? "Use at most 100 characters." : null) },
        { name: "code", label: "Code", required: true, value: subject?.code ?? "", help: "Like MATH7 or GEN-MATH.", check: (value) => (value.trim().length > 20 ? "Use 20 characters or fewer." : null) },
        // The Senior High details are the Admin's (team decision, Nov 21, 2026).
        ...(isAdmin
          ? [
              { name: "level", label: "Department", type: /** @type {const} */ ("select"), required: true, value: subject?.level ?? "", help: "Junior High or Senior High. A Chairperson sees only Junior High subjects; the Master Teacher only Senior High ones.", options: [{ value: "JHS", label: "Junior High" }, { value: "SHS", label: "Senior High" }] },
              { name: "term_no", label: year.term_label, type: /** @type {const} */ ("select"), required: true, value: subject ? (subject.term_no ?? "year") : "year", disabled: !!subject?.locked_reason, help: `Whole year, or one ${year.term_label.toLowerCase()} only.`, options: [{ value: "year", label: "Whole year" }, ...options.terms.map((/** @type {any} */ term) => ({ value: term.term_no, label: term.name }))] },
            ]
          : []),
        { name: "learning_mode", label: "Mode of learning", type: "select", required: true, value: subject?.learning_mode ?? "F2F", options: Object.entries(MODES).map(([value, label]) => ({ value, label })) },
        { name: "is_priority", label: "Priority (placed first, like PE)", type: "checkbox", value: subject?.is_priority ?? false },
        { name: "is_active", label: "Offered this school year", type: "checkbox", value: subject?.is_active ?? true },
      ],
      submitLabel: subject ? "Save changes" : "Add subject",
      onSubmit: async (values) => {
        // No grade and no minutes (beneficiary review, Nov 21, 2026): the grade comes from the
        // section in the Schedule Plotter, and the minutes from the schedule.
        const body = {
          ...(isAdmin ? { level: values.level } : {}),
          track_id: subject?.track_id ?? null,
          term_no: isAdmin ? (values.term_no === "year" ? null : Number(values.term_no)) : (subject?.term_no ?? null),
          code: values.code.trim(),
          name: values.name.trim(),
          subject_type: subject?.subject_type ?? "core",
          learning_mode: values.learning_mode,
          is_priority: values.is_priority,
          is_active: values.is_active,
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
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Name, code or track", "aria-label": "Search subjects", oninput: () => { ui.search = searchInput.value; draw(); } }));

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "book", title: "Subjects", description: `The subjects of S.Y. ${year.name}. They are given to each section in the Schedule Plotter.`, crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Subjects" }], actions: [h("button", { type: "button", class: "btn btn-primary", onclick: () => subjectForm() }, icon("plus"), "Add subject")] }),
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
          { label: "Code", cell: (subject) => subject.code ?? "–" },
          { label: "Department", cell: (subject) => h("span", { class: `badge ${subject.level === "SHS" ? "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100" : subject.level === "JHS" ? "bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100" : "bg-surface-muted text-muted-foreground"}` }, subject.level === "SHS" ? "Senior High" : subject.level === "JHS" ? "Junior High" : "Both") },
          { label: "Mode of learning", cell: (subject) => MODES[/** @type {keyof typeof MODES} */ (subject.learning_mode)] ?? "Face to face" },
          ...(isAdmin ? [{ label: year.term_label, cell: (/** @type {any} */ subject) => [termName(subject.term_no), subject.track ? ` · ${subject.track}` : ""].join("") }] : []),
          { label: "Status", cell: (subject) => h("span", { class: "flex flex-wrap gap-1" }, subject.is_priority ? h("span", { class: "badge bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100" }, "Priority") : null, h("span", { class: `badge ${subject.is_active ? "bg-success/10 text-success" : "bg-surface-muted text-muted-foreground"}` }, subject.is_active ? "Offered" : "Not offered")) },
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
      const shown = subjects.filter((/** @type {any} */ subject) => (ui.term === "" || String(subject.term_no ?? "year") === ui.term) && (!ui.level || !subject.level || subject.level === ui.level) && (!words || `${subject.name} ${subject.code ?? ""} ${subject.track ?? ""}`.toLowerCase().includes(words)));
      const levelButton = (/** @type {string} */ value, /** @type {string} */ label) => h("button", { type: "button", "aria-pressed": String(ui.level === value), class: `btn border ${ui.level === value ? "border-brand bg-brand text-white" : "bg-surface"}`, onclick: () => { ui.level = value; draw(); } }, label);

      replace(
        content,
        h(
          "div",
          { class: "card flex flex-col gap-3 p-3 lg:flex-row lg:items-end lg:justify-between" },
          h("div", { role: "group", "aria-label": "Department", class: "flex flex-wrap gap-2" }, levelButton("", "All"), levelButton("JHS", "Junior High"), levelButton("SHS", "Senior High")),
          h("div", { class: "relative min-w-0 lg:w-80" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), searchInput),
          !isAdmin ? null : h("div", { class: "lg:w-56" }, searchableSelect({ label: "Filter", placeholder: `Whole year or a ${year.term_label.toLowerCase()}`, value: ui.term, options: [{ value: "year", label: "Whole year" }, ...options.terms.map((/** @type {any} */ term) => ({ value: String(term.term_no), label: term.name }))], onChange: (value) => { ui.term = String(value); draw(); } })),
          // With "Any time" gone (Nov 30, 2026), this shows every subject again.
          !isAdmin || !ui.term ? null : h("button", { type: "button", class: "btn btn-outline", onclick: () => { ui.term = ""; draw(); } }, icon("x"), "Clear filter"),
        ),
        subjects.length === 0
          ? emptyState({ title: "No subjects yet", text: `Add the subjects of S.Y. ${year.name}: just their names. They are given to each section in the Schedule Plotter.`, action: h("button", { type: "button", class: "btn btn-primary", onclick: () => subjectForm() }, icon("plus"), "Add subject") })
          : shown.length === 0
            ? noMatches({
                noun: "subject",
                search: ui.search,
                filters: [ui.level === "JHS" ? "Junior High" : ui.level === "SHS" ? "Senior High" : null, ui.term === "year" ? "Whole year" : ui.term ? termName(Number(ui.term)) : null],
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
