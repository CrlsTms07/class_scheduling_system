// @ts-check
/**
 * Step 1 of the setup: Teachers, with their department, designation and teaching-related tasks per
 * term, and a page for each teacher with their classes. A record may exist without an account.
 * Teaching personnel only, and no education fields (team decisions, Nov 21, 2026: the system's one
 * focus is class scheduling). Departments and designations are added, renamed and deleted right in
 * their dropdowns.
 */
import { SHIFT_LABELS, defaultShift, shiftOptions } from "@/lib/shifts.js";
import { session } from "@/state/session.js";
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { dataList, editButton } from "@/components/data-list.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { openListEditor } from "@/components/list-editor.js";
import { skeletonList, skeletonPage } from "@/components/loading.js";
import { breadcrumbs, emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { api, errorMessage } from "@/api/client.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { load, watch } from "@/state/cache.js";
import { termState } from "@/state/term.js";
import { DAY_NAMES } from "@/lib/schedule.js";
import { formatTime } from "@/lib/time.js";

const SHIFTS = SHIFT_LABELS;
const LEVEL_TABS = [["", "All"], ["JHS", "Junior High"], ["SHS", "Senior High"], ["none", "No classes yet"]];
const LEVEL_NAMES = { JHS: "Junior High", SHS: "Senior High" };
/** The suffixes a name may have, as SaveTeacherRequest allows (Dec 4, 2026). */
const SUFFIXES = ["Jr.", "Sr.", "II", "III", "IV", "V"];

/**
 * Where a teacher belongs, beside their name (team decision, Nov 22, 2026): "Junior High" or "Senior
 * High" (their department), and "Also teaches Senior High" when they have classes in the other level.
 * @param {any} teacher
 */
function levelBadges(teacher) {
  const home = /** @type {"JHS" | "SHS" | null} */ (teacher.home_level ?? null);
  const other = (teacher.levels ?? []).filter((/** @type {string} */ level) => level !== home);
  return h(
    "div",
    { class: "flex flex-wrap gap-1" },
    home ? h("span", { class: `badge ${home === "SHS" ? "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100" : "bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100"}` }, LEVEL_NAMES[home]) : null,
    home ? other.map((/** @type {"JHS" | "SHS"} */ level) => h("span", { class: "badge bg-surface-muted text-muted-foreground" }, `Also teaches ${LEVEL_NAMES[level]}`)) : null,
  );
}

/**
 * Two names that are likely the same teacher (Dec 3, 2026): the same last name and suffix, and first names
 * that match or where one is only an initial ("J." and "Jeiel"); a middle name counts only when both have one.
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 */
export function likelySameTeacher(a, b) {
  const plain = (/** @type {unknown} */ name) => String(name ?? "").replaceAll(".", " ").trim().toLowerCase().replace(/\s+/g, " ");
  const fits = (/** @type {string} */ x, /** @type {string} */ y) => {
    if (!x || !y || x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return /^(\p{L}\s*)+$/u.test(short) && short.replaceAll(" ", "").length <= 2 && long[0] === short[0];
  };
  if (!plain(a.first_name) || !plain(b.first_name) || !plain(b.last_name)) return false;
  return plain(a.last_name) === plain(b.last_name) && plain(a.suffix) === plain(b.suffix) && fits(plain(a.first_name), plain(b.first_name)) && fits(plain(a.middle_name), plain(b.middle_name));
}

/** @type {import("@/router.js").RenderPage} */
export async function render(container, { query }) {
  const term = termState.term;
  if (!term) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "Start a school year first, on the School Years page." })));
    return;
  }
  const ui = { search: "", level: "", status: "active" };
  const content = h("div", { class: "space-y-5" }, skeletonList(5));
  /** @type {any} */
  let options = { departments: [], designations: [], tasks: [] };

  const addOption = (/** @type {string} */ type) => async (/** @type {string} */ typed) => {
    const { data } = /** @type {{ data: { id: number, name: string } }} */ (await api(`/personnel-options/${type}`, { method: "POST", body: { name: typed } }));
    return { value: data.id, label: data.name };
  };
  /**
   * Departments belong to Junior High or Senior High (Nov 21, 2026). The Admin chooses which one
   * first; a Chairperson or Master Teacher only sees and adds those of their own level.
   */
  const isAdmin = session.user?.role === "super_admin";
  /** @type {{ level: string }} */
  const deptChoice = { level: "" };
  const LEVELS = { JHS: "Junior High", SHS: "Senior High" };
  const departmentOptions = (/** @type {string} */ level) =>
    options.departments
      .filter((/** @type {any} */ item) => !isAdmin || !level || item.level === level || item.level === null)
      .map((/** @type {any} */ item) => ({ value: item.id, label: item.name, hint: isAdmin && item.level === null ? "Level not set yet" : undefined }));
  /** Add, rename and delete a designation right in its dropdown. */
  const listActions = (/** @type {string} */ type) => ({
    onCreate: addOption(type),
    onRename: async (/** @type {{ value: string | number }} */ option, /** @type {string} */ name) => { await changeRecord(`/personnel-options/${type}/${option.value}`, "PUT", { name }); },
    onDelete: async (/** @type {{ value: string | number }} */ option) => { await changeRecord(`/personnel-options/${type}/${option.value}`, "DELETE"); },
  });

  // Teaching-related tasks (ICT Coordinator, Lab Manager...): their list is kept here.
  const editTasks = () =>
    openListEditor({
      title: "Teaching-related tasks",
      description: "The tasks a teacher can have in a term. A task can be deleted only when no teacher has it.",
      load: async () => {
        const loaded = await getRecords("/personnel-options");
        return [{
          label: "Tasks",
          noun: "task",
          items: loaded.tasks,
          add: (/** @type {string} */ name) => changeRecord("/personnel-options/teaching-tasks", "POST", { name }),
          remove: (/** @type {{ id: number }} */ item) => changeRecord(`/personnel-options/teaching-tasks/${item.id}`, "DELETE"),
        }];
      },
    });

  const teacherForm = async (/** @type {any} */ teacher = null) => {
    // The choices are loaded first, so a quick tap never opens an empty form.
    options = await getRecords("/personnel-options");
    const others = (await getRecords(`/terms/${term.id}/teachers`)).filter((/** @type {any} */ item) => item.id !== teacher?.id);
    /** One record per teacher, said while typing (Dec 2-3, 2026): the same name, or one with an initial ("J. Baculod"), as the server checks. */
    const repeatCheck = (/** @type {string} */ _value, /** @type {Record<string, any>} */ values) => {
      const same = others.find((/** @type {any} */ item) => likelySameTeacher(item, values));
      return same ? `This teacher is already on the Teachers list as ${same.printed_name}. Edit that record instead, or type the full first name if this is another person.` : null;
    };
    deptChoice.level = teacher?.department_level ?? "";
    openFormDialog({
      title: teacher ? `Edit ${teacher.printed_name}` : "Add a teacher",
      description: `A teaching personnel record. Tasks are for ${term.name}.`,
      fields: [
        { name: "first_name", label: "First Name", required: true, value: teacher?.first_name },
        // Middle initial only, and a suffix from a short list (Dec 4, 2026); the server checks the same.
        { name: "middle_name", label: "Middle Initial", value: teacher?.middle_name ? teacher.middle_name.charAt(0).toUpperCase() : "", help: "One letter, like D.", check: (value) => (value.trim() && !/^\p{L}\.?$/u.test(value.trim()) ? "Type one letter, like D." : null) },
        { name: "last_name", label: "Last Name", required: true, value: teacher?.last_name, check: repeatCheck },
        { name: "suffix", label: "Suffix", type: "select", value: teacher?.suffix ?? "", options: [{ value: "", label: "None" }, ...SUFFIXES.map((suffix) => ({ value: suffix, label: suffix }))], help: "Like Jr. or III." },
        // The Admin chooses Junior High or Senior High first; then the list shows that level's departments.
        ...(isAdmin ? [{ name: "department_level", label: "Department of", type: /** @type {const} */ ("select"), required: true, value: teacher?.department_level ?? "", options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })), help: "Junior High or Senior High. The departments of that level show below.", check: (/** @type {any} */ value) => { deptChoice.level = value ?? ""; return null; } }] : []),
        { name: "department_id", label: "Department", type: "select", required: true, value: teacher?.department_id ?? "", help: isAdmin ? "Choose Junior High or Senior High first, then its department. The list of departments is kept in Users & Roles → Departments." : "Your level's departments. Only the Admin adds or deletes departments.", options: departmentOptions(teacher?.department_level ?? ""), optionsFor: (values) => departmentOptions(values.department_level ?? ""), check: (value, values) => (isAdmin && !values.department_level ? "Choose Junior High or Senior High first." : null) },
        { name: "designation_id", label: "Designation", type: "select", required: true, value: teacher?.designation_id ?? "", help: "Like Teacher I or Master Teacher I. Type a new name to add it; use the pencil or trash beside a name to rename or delete it.", options: options.designations.map((/** @type {any} */ item) => ({ value: item.id, label: item.name })), ...listActions("designations") },
        { name: "shift", label: "Shift", type: "select", required: true, value: teacher?.shift ?? defaultShift(session.user?.role), options: shiftOptions(session.user?.role, teacher?.shift) },
        { name: "task_ids", label: `Tasks this ${term.school_year.term_label.toLowerCase()}`, type: "multi", wide: true, value: teacher?.task_ids ?? [], options: options.tasks.map((/** @type {any} */ item) => ({ value: item.id, label: item.name })), help: "Like ICT Coordinator, SSG Adviser or Lab Manager. Change the list of tasks with Tasks on the Teachers page." },
        { name: "is_active", label: "Active (can be given subjects)", type: "checkbox", value: teacher?.is_active ?? true },
      ],
      submitLabel: teacher ? "Save changes" : "Add teacher",
      onSubmit: async (values) => {
        const id = (/** @type {any} */ value) => (value === "" || value === null ? null : Number(value));
        const { department_level: level, ...rest } = values;
        const body = { ...rest, ...(isAdmin ? { department_level: level || null } : {}), middle_name: values.middle_name.trim().charAt(0).toUpperCase() || null, suffix: values.suffix || null, department_id: id(values.department_id), designation_id: id(values.designation_id), task_ids: values.task_ids.map(Number) };
        await changeRecord(teacher ? `/terms/${term.id}/teachers/${teacher.id}` : `/terms/${term.id}/teachers`, teacher ? "PUT" : "POST", body);
        return `${values.first_name} ${values.last_name} was ${teacher ? "saved" : "added"}.`;
      },
      remove: teacher ? { label: "Delete this teacher", message: `This deletes the record of ${teacher.printed_name}.`, blockedReason: teacher.cannot_delete_reason, run: async () => { await changeRecord(`/teachers/${teacher.id}`, "DELETE"); return `${teacher.printed_name} was deleted.`; } } : undefined,
    });
  };

  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input", placeholder: "Name, department or designation", "aria-label": "Search teachers", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "users", title: "Teachers", description: `The teachers, ${term.name}, S.Y. ${term.school_year.name}, with their loads. Non-teaching personnel are not part of the system.`, crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Teachers" }], actions: [h("button", { type: "button", class: "btn btn-outline", onclick: editTasks }, icon("clipboard"), "Tasks"), h("button", { type: "button", class: "btn btn-primary", onclick: () => teacherForm() }, icon("plus"), "Add teacher")] }),
      content,
    ),
  );

  const draw = async () => {
    try {
      const [teachers, loaded] = await Promise.all([getRecords(`/terms/${term.id}/teachers`), getRecords("/personnel-options")]);
      options = loaded;
      // Junior High / Senior High: the teacher's own level, or where they also teach (a borrowed
      // teacher shows in both, marked). "No classes yet": no class or advisory this term.
      const matchesLevel = (/** @type {any} */ teacher, /** @type {string} */ level) => level === "" || (level === "none" ? (teacher.levels ?? []).length === 0 : teacher.home_level === level || (teacher.levels ?? []).includes(level));
      const words = ui.search.trim().toLowerCase();
      const shown = teachers.filter((/** @type {any} */ teacher) => matchesLevel(teacher, ui.level) && (!ui.status || (ui.status === "active") === teacher.is_active) && (!words || `${teacher.first_name} ${teacher.last_name} ${teacher.printed_name} ${teacher.department ?? ""} ${teacher.designation ?? ""}`.toLowerCase().includes(words)));
      replace(
        content,
        h("div", { role: "tablist", "aria-label": "Department", class: "grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1 sm:flex sm:w-fit" }, LEVEL_TABS.map(([key, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(ui.level === key), class: `btn ${ui.level === key ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => { ui.level = key; draw(); } }, `${label} (${teachers.filter((/** @type {any} */ teacher) => matchesLevel(teacher, key)).length})`))),
        h("div", { class: "card grid gap-3 p-3 sm:grid-cols-2" },
          h("div", { class: "space-y-1" }, h("label", { class: "field-label" }, "Search"), searchInput),
          searchableSelect({ label: "Status", value: ui.status, options: [{ value: "", label: "Active and inactive" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }], onChange: (value) => { ui.status = String(value); draw(); } }),
        ),
        teachers.length === 0
          ? emptyState({ title: "No teachers yet", text: "Add the school's teachers. A teacher can also be added in step 2 of the Schedule Plotter (Add Schedule) by typing a new name.", action: h("button", { type: "button", class: "btn btn-primary", onclick: () => teacherForm() }, icon("plus"), "Add teacher") })
          : shown.length === 0
            ? noMatches({
                noun: "teacher",
                search: ui.search,
                filters: [
                  ui.level ? LEVEL_TABS.find(([key]) => key === ui.level)?.[1] : null,
                  ui.status === "active" ? "Active" : ui.status === "inactive" ? "Inactive" : null,
                ],
                onClear: () => {
                  Object.assign(ui, { search: "", level: "", status: "" });
                  searchInput.value = "";
                  draw();
                },
              })
            : dataList({
                label: "Teachers",
                items: shown,
                columns: [
                  { label: "Name", primary: true, cell: (/** @type {any} */ teacher) => h("div", { class: "space-y-1" }, h("a", { href: `/teachers/${teacher.id}`, class: "inline-flex min-h-11 items-center text-brand underline-offset-2 hover:underline" }, teacher.printed_name), levelBadges(teacher)) },
                  { label: "Department", cell: (/** @type {any} */ teacher) => teacher.department ?? h("span", { class: "badge bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" }, "No department yet") },
                  { label: "Shift", cell: (/** @type {any} */ teacher) => SHIFTS[/** @type {keyof typeof SHIFTS} */ (teacher.shift)] },
                  // The loads of the term picked at the top: its classes (Dec 3, 2026); a new term starts at 0.
                  { label: "Loads", cell: (/** @type {any} */ teacher) => { const loads = teacher.loads ?? teacher.assigned; return h("span", { class: "block" }, h("span", { class: `block font-semibold ${loads > teacher.max_subjects ? "text-danger" : loads === teacher.max_subjects ? "text-warning" : ""}` }, `${loads} of ${teacher.max_subjects}`), h("span", { class: "block text-small text-muted-foreground" }, loads > teacher.max_subjects ? `Overload: ${loads - teacher.max_subjects} over the limit` : `${loads === 1 ? "class" : "classes"} this ${termState.term?.school_year.term_label.toLowerCase() ?? "term"}${teacher.advisory ? " · adviser" : ""}`)); } },
                  { label: "Advisory", cell: (/** @type {any} */ teacher) => teacher.advisory ?? "–" },
                  { label: "Account", cell: (/** @type {any} */ teacher) => teacher.account_email ?? "None" },
                ],
                actions: (/** @type {any} */ teacher) => [teacher.can_edit === false ? h("span", { class: "inline-flex min-h-11 items-center gap-1 text-small text-muted-foreground", title: `Only the ${teacher.home_level === "SHS" ? "Senior High Master Teacher" : "Junior High Chairperson"} or the Admin can change this record.` }, icon("lock", "size-4"), "View only") : editButton(teacher.printed_name, () => teacherForm(teacher)), h("a", { href: `/teachers/${teacher.id}`, class: "btn btn-quiet" }, "Classes")],
              }),
      );
      if (query.get("edit") && !content.dataset.opened) {
        content.dataset.opened = "1";
        const wanted = teachers.find((/** @type {any} */ teacher) => teacher.id === Number(query.get("edit")));
        if (wanted) teacherForm(wanted);
      }
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };

  const stop = watch(["records"], draw);
  await draw();
  return stop;
}

/**
 * A teacher's week (team decision, Nov 27, 2026): one card per day, Monday to Friday, each opening
 * to its classes in time order with the time, section, grade, subject and room. Today's day is
 * open at first; a search finds a section, subject or room in every day.
 * @param {any[]} classes  from /terms/{term}/teachers/{teacher}/schedule
 */
function teacherDays(classes) {
  /** @type {{ day: number, start_time: string, end_time: string, minutes: number, room: string | null, status: string, section: string, section_name: string | null, section_id: number | null, grade: number | null, subject: string | null }[]} */
  const meetings = classes.flatMap((item) => item.meetings.map((/** @type {any} */ meeting) => ({ ...meeting, section: item.section, section_name: item.section_name ?? null, section_id: item.section_id, grade: item.grade ?? null, subject: item.subject })));
  const today = new Date().getDay();
  const ui = { search: "" };
  const list = h("div", { class: "space-y-3" });
  const lengthText = (/** @type {number} */ minutes) => (minutes % 60 === 0 ? `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}` : `${minutes} mins`);
  const STATUS = /** @type {Record<string, string>} */ ({ draft: "Draft", pending: "Pending" });

  const draw = () => {
    const words = ui.search.trim().toLowerCase();
    replace(
      list,
      [1, 2, 3, 4, 5].map((day) => {
        const items = meetings
          .filter((meeting) => meeting.day === day && (!words || `${meeting.section} ${meeting.subject ?? ""} ${meeting.room ?? ""}`.toLowerCase().includes(words)))
          .sort((a, b) => a.start_time.localeCompare(b.start_time));
        const sections = new Set(items.map((item) => item.section)).size;
        return h(
          "details",
          { class: "card group overflow-hidden", open: words ? items.length > 0 : day === today },
          h(
            "summary",
            { class: "flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-surface-muted [&::-webkit-details-marker]:hidden" },
            h("span", { class: "grid size-10 shrink-0 place-items-center rounded-lg bg-brand text-sm font-bold text-white", "aria-hidden": "true" }, DAY_NAMES[day].slice(0, day === 4 ? 2 : 1)),
            h("span", { class: "min-w-0 flex-1" }, h("span", { class: "block font-semibold" }, DAY_NAMES[day]), h("span", { class: "block text-small text-muted-foreground" }, items.length ? `${items.length} ${items.length === 1 ? "class" : "classes"} · ${sections} ${sections === 1 ? "section" : "sections"}` : "No classes")),
            icon("chevron-down", "size-5 text-muted-foreground transition-transform group-open:rotate-180"),
          ),
          items.length === 0
            ? h("p", { class: "border-t px-4 py-4 text-sm text-muted-foreground" }, words ? "Nothing matches the search on this day." : "No classes on this day.")
            : h(
                "ol",
                { class: "divide-y border-t" },
                items.map((item) =>
                  h(
                    "li",
                    { class: "flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3" },
                    h(
                      "div",
                      { class: "w-28 shrink-0" },
                      h("span", { class: "inline-flex rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium" }, lengthText(item.minutes)),
                      h("span", { class: "block font-semibold tabular-nums" }, formatTime(item.start_time)),
                      h("span", { class: "block text-xs tabular-nums text-muted-foreground" }, `to ${formatTime(item.end_time)}`),
                    ),
                    h(
                      "div",
                      { class: "min-w-0 flex-1" },
                      h(
                        "p",
                        { class: "flex flex-wrap items-center gap-2" },
                        item.section_id ? h("a", { href: `/schedule/sections/${item.section_id}`, class: "font-semibold text-foreground underline-offset-2 hover:text-brand hover:underline" }, item.section_name ?? item.section) : h("span", { class: "font-semibold" }, item.section),
                        item.grade ? h("span", { class: "badge bg-brand text-white" }, `Grade ${item.grade}`) : null,
                      ),
                      h("p", { class: "text-sm" }, item.subject ?? "Activity"),
                      h("p", { class: "text-small text-muted-foreground" }, item.room ?? "No room (asynchronous)"),
                    ),
                    STATUS[item.status] ? h("span", { class: "badge bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" }, STATUS[item.status]) : null,
                  ),
                ),
              ),
        );
      }),
    );
  };
  const search = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Section, subject or room", "aria-label": "Search the classes", oninput: onSearch((value) => { ui.search = value; draw(); }) }));
  draw();
  return h("div", { class: "space-y-3" }, h("div", { class: "relative sm:max-w-sm" }, h("span", { class: "pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-muted-foreground" }, icon("search")), search), list);
}

/** One teacher: their record and their classes this term. */
/** @type {import("@/router.js").RenderPage} */
export async function renderDetail(container, { params }) {
  const term = termState.term;
  if (!term) return;
  const teacherId = Number(params.teacherId);
  replace(container, skeletonPage());
  try {
    const [teachers, schedule] = await Promise.all([getRecords(`/terms/${term.id}/teachers`), load(["terms", term.id, "teachers", teacherId, "schedule"], async () => /** @type {{ data: any }} */ (await api(`/terms/${term.id}/teachers/${teacherId}/schedule`)).data)]);
    const teacher = teachers.find((/** @type {any} */ item) => item.id === teacherId);
    if (!teacher) {
      replace(container, h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "Teacher not found", text: "This teacher is not in the list for the term selected at the top.", action: h("a", { href: "/teachers", class: "btn btn-outline" }, "All teachers") })));
      return;
    }
    replace(
      container,
      h(
        "div",
        { class: "space-y-5 p-4 sm:p-6" },
        breadcrumbs([{ label: "Home", to: "/dashboard" }, { label: "Teachers", to: "/teachers" }, { label: teacher.printed_name }]),
        pageHeader({ icon: "user", title: teacher.printed_name, description: [teacher.home_level ? LEVEL_NAMES[/** @type {"JHS" | "SHS"} */ (teacher.home_level)] : null, teacher.designation, teacher.department, SHIFTS[/** @type {keyof typeof SHIFTS} */ (teacher.shift)]].filter(Boolean).join(" · "), actions: teacher.can_edit === false ? null : h("a", { href: `/teachers?edit=${teacher.id}`, class: "btn btn-outline" }, icon("pencil"), "Edit") }),
        h("div", { class: "grid grid-cols-2 gap-3 lg:grid-cols-4" },
          [["Subjects", `${teacher.assigned} of ${teacher.max_subjects}`], ["Minutes a week", String(schedule.minutes_per_week)], ["Advisory", teacher.advisory ?? "None"], ["Account", teacher.account_email ? "Linked" : "None"]].map(([label, value]) => h("div", { class: "card p-4" }, h("p", { class: "text-small text-muted-foreground" }, label), h("p", { class: "text-lg font-bold text-accent" }, value))),
        ),
        h(
          "section",
          { class: "space-y-3" },
          h(
            "div",
            { class: "flex flex-wrap items-end justify-between gap-3" },
            h("div", null, h("h2", { class: "text-lg font-semibold" }, "Sections & daily schedule"), h("p", { class: "text-small text-muted-foreground" }, `${term.name}: the days this teacher teaches, with the time, section and room of each class.`)),
            (() => {
              const sections = [...new Set(schedule.classes.map((/** @type {any} */ item) => item.section))];
              return sections.length ? h("div", { class: "flex flex-wrap gap-1" }, sections.map((name) => h("span", { class: "badge bg-foreground text-surface" }, name))) : null;
            })(),
          ),
          schedule.classes.length === 0 ? h("p", { class: "card p-4 text-sm text-muted-foreground" }, "No classes this term yet.") : teacherDays(schedule.classes),
        ),
      ),
    );
  } catch (error) {
    replace(container, h("p", { role: "alert", class: "p-6 text-danger" }, errorMessage(error)));
  }
}
