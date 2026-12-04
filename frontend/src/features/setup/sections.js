// @ts-check
/**
 * Step 3 of the setup: Sections of this school year, each with its grade, track (Senior High),
 * session (fixed for Grades 7 to 10, Nov 30, 2026), adviser (one advisory per teacher a year) and co-adviser.
 * A Chairperson or Master Teacher encodes the sections of their own grade levels.
 */
import { SHIFT_LABELS, defaultShift, sessionChoices } from "@/lib/shifts.js";
import { session } from "@/state/session.js";
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { dataList, editButton } from "@/components/data-list.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { openListEditor } from "@/components/list-editor.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { errorMessage } from "@/api/client.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { watch } from "@/state/cache.js";
import { termState } from "@/state/term.js";
import { setupGate } from "@/components/setup-gate.js";

const SHIFTS = SHIFT_LABELS;
/** The session of each Junior High grade (Nov 30, 2026), the same as config('school.grade_sessions'). */
const GRADE_SESSIONS = /** @type {Record<number, string>} */ ({ 7: "AM", 8: "PM", 9: "AM", 10: "PM" });

/** The last school year (by its first year) with Senior High strands, as in config/school.php. */
const STRANDS_UNTIL = 2026;

/** @type {import("@/router.js").RenderPage} */
export async function render(container, { query }) {
  const year = termState.term?.school_year;
  if (!year) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "Start a school year first, on the School Years page." })));
    return;
  }
  const ui = { search: "", grade: "" };
  const content = h("div", { class: "space-y-5" }, skeletonList(4));
  /** @type {any} */
  let options = { grade_levels: [], tracks: [], teachers: [], rooms: [] };

  /** This year's sections, to say at once when a name is taken. */
  /** @type {any[]} */
  let knownSections = [];
  const gate = await setupGate("sections");
  const sectionForm = async (/** @type {any} */ section = null) => {
    if (!section && !gate.ready) return;
    // The choices are loaded first, so a quick tap never opens an empty form.
    options = await getRecords(`/school-years/${year.id}/section-options`);
    /**
     * Advisers and co-advisers (Dec 4, 2026): teachers of the section's level (Junior High or Senior High)
     * with no advisory or co-advisory in another section this year. The server checks the same.
     */
    const teacherOptions = (/** @type {"adviser" | "co"} */ kind, /** @type {any} */ gradeId) => {
      const level = levelOf(gradeId);
      const free = (/** @type {any} */ id) => !id || id === section?.id;
      return [
        ...(kind === "co" ? [{ value: "", label: "No co-adviser" }] : []),
        ...options.teachers
          .filter((/** @type {any} */ teacher) => (!level || !teacher.level || teacher.level === level) && free(teacher.advises_section_id) && free(teacher.co_advises_section_id))
          .map((/** @type {any} */ teacher) => ({ value: teacher.id, label: teacher.name })),
      ];
    };
    // A Chairperson (Junior High) never sees Senior High fields, and the Master Teacher (Senior High)
    // never sees Junior High ones; the Admin sees both (team decision, Nov 21, 2026).
    const levels = new Set(options.grade_levels.map((/** @type {any} */ grade) => grade.level));
    const hasShs = levels.has("SHS");
    const hasJhs = levels.has("JHS");
    const levelOf = (/** @type {any} */ gradeId) => options.grade_levels.find((/** @type {any} */ grade) => String(grade.id) === String(gradeId))?.level;
    /** A Senior High section (or any section, for the Master Teacher, who has Senior High only). */
    const isShs = (/** @type {Record<string, any>} */ values) => levelOf(values.grade_level_id) === "SHS" || (!hasJhs && hasShs);
    openFormDialog({
      title: section ? `Edit ${section.label}` : "Add a section",
      description: section?.locked_reason ? `${section.locked_reason} The grade and shift can no longer change.` : `For S.Y. ${year.name}. Sections are encoded again each school year.`,
      fields: [
        { name: "name", label: "Section Name", required: true, value: section?.name, help: "Like Honesty or STEM 11-1", check: (value, values) => (knownSections.some((/** @type {any} */ other) => other.id !== section?.id && String(other.grade_level_id) === String(values.grade_level_id) && other.name.trim().toLowerCase() === String(value).trim().toLowerCase()) ? "This grade level already has a section with this name." : null) },
        { name: "grade_level_id", label: "Grade level", type: "select", required: true, value: section?.grade_level_id ?? "", disabled: !!section?.locked_reason, options: options.grade_levels.map((/** @type {any} */ grade) => ({ value: grade.id, label: `Grade ${grade.grade}` })) },
        { name: "shift", label: "Session", type: "select", required: true, value: section && section.shift !== "WHOLE_DAY" ? section.shift : defaultShift(session.user?.role), disabled: !!section?.locked_reason, help: "Junior High: AM or PM Session. Senior High: AM, PM or Mid-Day Session.", options: Object.entries(sessionChoices(section ? levelOf(section.grade_level_id) : null)).map(([value, label]) => ({ value, label })), optionsFor: (/** @type {Record<string, any>} */ values) => Object.entries(sessionChoices(levelOf(values.grade_level_id) ?? null)).map(([value, label]) => ({ value, label })), check: (/** @type {any} */ value, /** @type {any} */ values) => {
          const grade = options.grade_levels.find((/** @type {any} */ item) => String(item.id) === String(values.grade_level_id))?.grade;
          const fixed = GRADE_SESSIONS[grade];
          if (value && fixed && value !== fixed) return `Grade ${grade} sections are in the ${fixed} Session.`;
          return value === "PART_TIME" && levelOf(values.grade_level_id) === "JHS" ? "The Mid-Day Session is for Senior High only." : null;
        } },
        // Junior High sections (Grades 7 to 10) have no track or strand (Dec 3, 2026): the boxes show for Senior High only.
        ...(hasShs ? [{ name: "track_id", label: "Track", type: /** @type {const} */ ("select"), requiredWhen: isShs, shownWhen: isShs, help: "Required for Senior High sections, like Academic or TechPro.", check: (/** @type {any} */ value, /** @type {any} */ values) => (value && levelOf(values.grade_level_id) === "JHS" ? "Only Senior High sections have a track." : null), value: section?.track_id ?? "", options: [...options.tracks.map((/** @type {any} */ track) => ({ value: track.id, label: track.name }))] }] : []),
        // No strands from S.Y. 2027-2028 on (Dec 3, 2026), as in config/school.php `strands_until`.
        ...(hasShs && Number(year.name.slice(0, 4)) <= STRANDS_UNTIL ? [{ name: "strand", label: "Strand", requiredWhen: isShs, shownWhen: isShs, value: section?.strand ?? "", help: hasJhs ? "Required for Senior High sections, like Arts, Social Science and Humanities. Printed after the track." : "Like Arts, Social Science and Humanities. Printed after the track.", check: (/** @type {any} */ value, /** @type {any} */ values) => (String(value ?? "").trim() && levelOf(values.grade_level_id) === "JHS" ? "Only Senior High sections have a strand. Leave it empty." : String(value ?? "").length > 120 ? "Use at most 120 characters." : null) }] : []),
        { name: "adviser_id", label: "Adviser", type: "select", required: true, value: section?.adviser_id ?? "", options: teacherOptions("adviser", section?.grade_level_id), optionsFor: (/** @type {Record<string, any>} */ values) => teacherOptions("adviser", values.grade_level_id), help: "Teachers of this level with no advisory yet. A teacher has one advisory a year.", check: (value, values) => (value && String(value) === String(values.co_adviser_id) ? "The adviser and co-adviser must be different people." : null) },
        { name: "co_adviser_id", label: "Co-adviser", type: "select", value: section?.co_adviser_id ?? "", options: teacherOptions("co", section?.grade_level_id), optionsFor: (/** @type {Record<string, any>} */ values) => teacherOptions("co", values.grade_level_id), check: (value, values) => (value && String(value) === String(values.adviser_id) ? "The adviser and co-adviser must be different people." : null) },
      ],
      submitLabel: section ? "Save changes" : "Add section",
      onSubmit: async (values) => {
        const id = (/** @type {any} */ value) => (value === "" || value === null ? null : Number(value));
        const body = { name: values.name, grade_level_id: Number(values.grade_level_id), shift: values.shift, track_id: isShs(values) ? id(values.track_id) : null, strand: !isShs(values) ? null : values.strand?.trim() ? values.strand.trim() : (section?.strand ?? null), adviser_id: id(values.adviser_id), co_adviser_id: id(values.co_adviser_id), home_room_id: section?.home_room_id ?? null };
        await changeRecord(section ? `/sections/${section.id}` : `/school-years/${year.id}/sections`, section ? "PUT" : "POST", body);
        return `${values.name} was ${section ? "saved" : "added"}.`;
      },
      remove: section
        ? {
            label: "Delete this section",
            message: section.loading_count > 0 ? `This deletes ${section.label} with its teacher loading (${section.loading_count} ${section.loading_count === 1 ? "subject" : "subjects"}). No class is on its schedule yet, so nothing else is lost.` : `This deletes ${section.label}.`,
            // Only a schedule keeps a section; its teacher loading goes with it (Nov 22, 2026).
            blockedReason: section.delete_blocked_reason,
            run: async () => { await changeRecord(`/sections/${section.id}${section.loading_count > 0 ? "?with_loading=1" : ""}`, "DELETE"); return `${section.label} was deleted.`; },
          }
        : undefined,
    });
  };

  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input", placeholder: "Section, adviser or room", "aria-label": "Search sections", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  // Senior High tracks are chosen on sections, so they are managed here (Nov 25, 2026).
  const editTracks = () =>
    openListEditor({
      title: "Tracks",
      description: "Senior High tracks, like Academic or TechPro. Tracks are kept from year to year.",
      load: async () => {
        const loaded = await getRecords(`/school-years/${year.id}/subject-options`);
        return [{
          label: "Tracks",
          noun: "track",
          items: loaded.tracks,
          add: (name) => changeRecord("/tracks", "POST", { name }),
          remove: session.user?.role === "super_admin" ? (track) => changeRecord(`/tracks/${track.id}`, "DELETE") : undefined,
          note: session.user?.role === "super_admin" ? undefined : "Only the Admin can delete a track.",
        }];
      },
    });

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "team", title: "Sections", description: `The sections of S.Y. ${year.name}, each with its adviser and room.`, crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Sections" }], actions: [session.user?.role === "super_admin" ? h("button", { type: "button", class: "btn btn-outline", onclick: editTracks }, icon("layers"), "Tracks (Senior High)") : null, h("a", { href: "/reports?tab=advisers", class: "btn btn-outline" }, icon("folder"), "Adviser summary"), h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => sectionForm() }, icon("plus"), "Add section")] }),
      gate.notice,
      content,
    ),
  );

  const draw = async () => {
    try {
      const [sections, loaded] = await Promise.all([getRecords(`/school-years/${year.id}/sections`), getRecords(`/school-years/${year.id}/section-options`)]);
      knownSections = sections;
      options = loaded;
      const words = ui.search.trim().toLowerCase();
      const grades = [...new Set(sections.map((/** @type {any} */ section) => section.grade))].sort((a, b) => a - b);
      const shown = sections.filter((/** @type {any} */ section) => (!ui.grade || section.grade === Number(ui.grade)) && (!words || `${section.label} ${section.adviser ?? ""} ${section.co_adviser ?? ""} ${section.home_room ?? ""}`.toLowerCase().includes(words)));
      replace(
        content,
        h("div", { class: "card grid gap-3 p-3 sm:grid-cols-2" }, h("div", { class: "space-y-1" }, h("label", { class: "field-label" }, "Search"), searchInput), searchableSelect({ label: "Grade level", value: ui.grade, options: [{ value: "", label: "All grades" }, ...grades.map((grade) => ({ value: String(grade), label: `Grade ${grade}` }))], onChange: (value) => { ui.grade = String(value); draw(); } })),
        sections.length === 0
          ? emptyState({ title: "No sections yet", text: "Add your first section. A schedule is made for each one.", action: h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => sectionForm() }, icon("plus"), "Add section") })
          : shown.length === 0
            ? noMatches({
                noun: "section",
                search: ui.search,
                filters: [ui.grade ? `Grade ${ui.grade}` : null],
                onClear: () => {
                  Object.assign(ui, { search: "", grade: "" });
                  searchInput.value = "";
                  draw();
                },
              })
            : dataList({
                label: "Sections",
                items: shown,
                columns: [
                  { label: "Section", primary: true, cell: (/** @type {any} */ section) => section.label },
                  ...(options.grade_levels.some((/** @type {any} */ grade) => grade.level === "SHS") ? [{ label: "Track (SHS)", cell: (/** @type {any} */ section) => section.track ?? "–" }] : []),
                  { label: "Shift", cell: (/** @type {any} */ section) => SHIFTS[/** @type {keyof typeof SHIFTS} */ (section.shift)] },
                  { label: "Adviser", cell: (/** @type {any} */ section) => section.adviser ?? h("span", { class: "text-warning" }, "None yet") },
                  { label: "Co-adviser", cell: (/** @type {any} */ section) => section.co_adviser ?? "–" },
                ],
                actions: (/** @type {any} */ section) => [editButton(section.label, () => sectionForm(section)), h("a", { href: `/schedule/sections/${section.id}`, class: "btn btn-quiet" }, "Schedule")],
              }),
      );
      if (query.get("add") === "1" && !content.dataset.opened) {
        content.dataset.opened = "1";
        sectionForm();
      }
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };

  const stop = watch(["records"], draw);
  await draw();
  return stop;
}
