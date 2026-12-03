// @ts-check
/**
 * Schedule Plotter, step 1: Assign Section (team decision, Dec 2, 2026). A tab per building, a card per
 * classroom with its sections, and "+ Section" opening the room, where the sections made on the
 * Sections page are ticked for it. The room becomes the room of every class of the section.
 */
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { setBusy } from "@/components/dialog.js";
import { skeletonList, skeletonPage } from "@/components/loading.js";
import { emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { searchableSelect } from "@/components/searchable-select.js";
import { toast } from "@/components/toast.js";
import { api, errorMessage } from "@/api/client.js";
import { getRecords } from "@/api/records.js";
import { getScheduleMap, getSections } from "@/api/schedule.js";
import { invalidate, watch } from "@/state/cache.js";
import { termState, termWord } from "@/state/term.js";
import { SHIFT_LABELS } from "@/lib/shifts.js";
import { openCopyDialog } from "./copy-dialog.js";
import { plotterSteps } from "./steps.js";

/** Sections a classroom holds at most (Dec 3, 2026), as in config/school.php `room_sections`. */
const ROOM_SECTIONS = 2;
const SEARCH = "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground";

/** @type {import("@/router.js").RenderPage} */
export async function render(container) {
  const term = termState.term;
  if (!term) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "The Admin starts a school year on the School Years page." })));
    return;
  }
  const otherTerms = termState.terms.filter((other) => other.school_year.id === term.school_year.id && other.id !== term.id);
  const ui = { building: /** @type {number | null} */ (null), search: "" };
  /** @type {import("@/lib/schedule-map.js").ScheduleMap | null} */
  let map = null;
  /** @type {import("@/lib/schedule-map.js").SectionSummary[]} */
  let sections = [];
  /** How many of each setup record there are, for "Set up first" (Dec 2, 2026). */
  let counts = { teachers: 0, subjects: 0 };

  const content = h("div", { class: "space-y-4" }, skeletonList(4));
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Room or section", "aria-label": "Search rooms and sections", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({
        icon: "calendar-plus",
        title: "Schedule Plotter",
        description: `Build the weekly timetable of each section: its classroom, class times, subjects and teachers. ${term.name}, S.Y. ${term.school_year.name}.`,
        crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Schedule Plotter" }],
        actions: otherTerms.length ? h("button", { type: "button", class: "btn btn-outline", onclick: () => openCopyDialog({ term, otherTerms, sections }) }, icon("copy"), `Copy from another ${termWord(term)}`) : null,
      }),
      plotterSteps(1, null),
      content,
    ),
  );

  /** A section chip: opens step 2 for it. @param {import("@/lib/schedule-map.js").SectionSummary} section */
  const chip = (section) => h("a", { href: `/plotter/sections/${section.id}/schedule`, class: "inline-flex min-h-11 items-center gap-1 rounded-full bg-surface-muted px-3 text-sm font-medium hover:bg-brand-soft hover:text-brand", title: "Set its schedule" }, `G${section.grade} – ${section.name}`, icon("external", "size-3"));

  /** The setup pages, in their order; the plotter waits until each has records (Dec 2, 2026). */
  const setupFirst = () => {
    if (!map) return null;
    const rooms = map.buildings.reduce((total, building) => total + building.rooms.length, 0);
    const steps = [
      { label: "Teachers", text: "the teaching personnel", href: "/teachers", icon: /** @type {const} */ ("users"), count: counts.teachers },
      { label: "Subjects", text: "the subjects of the school year", href: "/subjects", icon: /** @type {const} */ ("book"), count: counts.subjects },
      { label: "Sections", text: "the sections, with their advisers", href: "/sections", icon: /** @type {const} */ ("users"), count: sections.length },
      { label: "Rooms & Buildings", text: "the buildings and their classrooms", href: "/buildings", icon: /** @type {const} */ ("building"), count: rooms },
    ];
    const next = steps.find((step) => step.count === 0);
    if (!next) return null;
    return h(
      "section",
      { class: "card space-y-4 p-5", "aria-label": "Set up first" },
      h("div", null, h("h2", { class: "text-lg font-semibold" }, "Set up first"), h("p", { class: "text-sm text-muted-foreground" }, "The schedule is made from these records. Add them in this order, then come back here.")),
      h("ol", { class: "space-y-2" }, steps.map((step, index) => {
        const isDone = step.count > 0;
        return h(
          "li",
          { class: `flex flex-wrap items-center gap-3 rounded-lg border p-3 ${step === next ? "border-brand bg-brand-soft/40" : ""}` },
          h("span", { class: `grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold ${isDone ? "bg-success text-white" : "bg-surface-muted"}`, "aria-hidden": "true" }, isDone ? icon("check", "size-4") : String(index + 1)),
          h("div", { class: "min-w-0 flex-1" }, h("p", { class: "font-medium" }, `${index + 1}. ${step.label}`), h("p", { class: "text-small text-muted-foreground" }, isDone ? `Done: ${step.count} added.` : `Not yet: add ${step.text}.`)),
          isDone ? null : h("a", { href: step.href, class: `btn ${step === next ? "btn-primary" : "btn-outline"}` }, icon(step.icon), `Open ${step.label}`),
        );
      })),
    );
  };

  const draw = () => {
    if (!map) return;
    const notReady = setupFirst();
    if (notReady) {
      replace(content, notReady);
      return;
    }
    const buildings = map.buildings;
    if (buildings.length === 0) {
      replace(content, emptyState({ title: "No rooms yet", text: "Add the buildings and rooms on the Rooms & Buildings page first.", action: h("a", { href: "/buildings", class: "btn btn-primary" }, icon("building"), "Open Rooms & Buildings") }));
      return;
    }
    const building = buildings.find(({ id }) => id === ui.building) ?? buildings[0];
    const words = ui.search.trim().toLowerCase();
    const rooms = building.rooms.filter((room) => !words || `${room.room_number} ${room.room_name ?? ""} ${room.sections.map((section) => `g${section.grade} ${section.name}`).join(" ")}`.toLowerCase().includes(words));
    replace(
      content,
      map.unassigned.length
        ? h("div", { role: "status", class: "flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" }, icon("warning", "size-4"), h("span", { class: "font-medium" }, `Not in a classroom yet (${map.unassigned.length}):`), map.unassigned.map((section) => h("span", { class: "rounded-full bg-white/70 px-2 py-0.5 dark:bg-black/30" }, `G${section.grade} – ${section.name}`)))
        : null,
      h(
        "div",
        { class: "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between" },
        h("div", { role: "tablist", "aria-label": "Building", class: "flex gap-1 overflow-x-auto rounded-xl bg-surface-muted p-1" }, buildings.map((item) => h("button", { type: "button", role: "tab", "aria-selected": String(item.id === building.id), class: `btn shrink-0 px-6 ${item.id === building.id ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => { ui.building = item.id; draw(); } }, item.name))),
        h("div", { class: "relative lg:w-80" }, h("span", { class: SEARCH }, icon("search")), searchInput),
      ),
      h("p", { class: "text-sm text-muted-foreground" }, "Put each section in its classroom. Its classes are held there. Laboratories are chosen per class in step 2."),
      rooms.length === 0
        ? words
          ? noMatches({ noun: "room", search: ui.search, onClear: () => { ui.search = ""; searchInput.value = ""; draw(); } })
          : emptyState({ title: "No rooms in this building", text: "Add its rooms on the Rooms & Buildings page." })
        : h(
            "ul",
            { class: "grid gap-4 lg:grid-cols-2" },
            rooms.map((room) =>
              h(
                "li",
                { class: "card flex flex-wrap items-center gap-4 p-5 transition hover:shadow-md" },
                h("div", { class: "w-24 shrink-0" }, h("p", { class: "text-xl font-bold text-brand" }, room.room_number), h("p", { class: "text-small text-muted-foreground" }, building.name)),
                h("div", { class: "min-w-0 flex-1 space-y-1" }, h("p", { class: "text-small text-muted-foreground" }, room.is_lab ? `${room.room_name ?? "Laboratory"} · used by` : "Sections"), room.sections.length ? h("div", { class: "flex flex-wrap gap-2" }, room.sections.map(chip)) : h("p", { class: "text-sm text-muted-foreground" }, room.is_lab ? "No classes here yet" : "None yet")),
                // A laboratory is no section's classroom (Dec 4, 2026): it is chosen for a class in step 2.
                room.is_lab
                  ? h("span", { class: "badge shrink-0 bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100", title: "Choose it for a class in step 2 (Add Schedule, Room)" }, "Laboratory · chosen per class")
                  : h("a", { href: `/plotter/rooms/${room.id}`, class: "btn btn-outline shrink-0", "aria-label": `Add sections to room ${room.room_number}` }, icon("plus"), "Section"),
              ),
            ),
          ),
    );
  };

  const load = async () => {
    try {
      const [loadedMap, loadedSections, teachers, subjects] = await Promise.all([getScheduleMap(term.id), getSections(term.id), getRecords(`/terms/${term.id}/teachers`), getRecords(`/school-years/${term.school_year.id}/subjects`)]);
      [map, sections, counts] = [loadedMap, loadedSections, { teachers: teachers.length, subjects: subjects.length }];
      draw();
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };
  const stop = watch(["terms", term.id], load);
  await load();
  return stop;
}

/** A classroom: tick the sections held in it (Dec 2, 2026). */
/** @type {import("@/router.js").RenderPage} */
export async function renderRoom(container, { params, navigate }) {
  const term = termState.term;
  if (!term) return;
  const roomId = Number(params.roomId);
  replace(container, skeletonPage());
  try {
    const [buildings, sections] = await Promise.all([getRecords("/buildings"), getRecords(`/school-years/${term.school_year.id}/sections`)]);
    const building = buildings.find((/** @type {any} */ item) => item.rooms.some((/** @type {any} */ room) => room.id === roomId));
    const room = building?.rooms.find((/** @type {any} */ item) => item.id === roomId);
    if (room?.is_lab) {
      replace(container, h("div", { class: "p-4 sm:p-6" }, emptyState({ title: `Room ${room.room_number} is a laboratory`, text: "Laboratories are no section's classroom. Choose this room for a class in step 2: Add Schedule, then Room.", action: h("a", { href: "/plotter", class: "btn btn-outline" }, "Back to the rooms") })));
      return;
    }
    if (!building || !room) {
      replace(container, h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "Room not found", text: "It may have been deleted.", action: h("a", { href: "/plotter", class: "btn btn-outline" }, "Back to the rooms") })));
      return;
    }
    // Sections of the room's department (a shared building takes both). One in another room stays listed
    // but cannot be ticked: a section is in one room only (Dec 3, 2026).
    const fits = sections.filter((/** @type {any} */ section) => !building.department || section.level === building.department);
    /**
     * Why a section cannot be ticked too (Dec 3, 2026): at most 2 a room, one AM and one PM section in
     * Junior High, one Grade 11 and one Grade 12 section in Senior High (the server says the same).
     * @param {any} section
     */
    const blockedReason = (section) => {
      if (chosen.has(section.id)) return null;
      if (section.home_room_id && section.home_room_id !== roomId) return `Already in ${section.home_room ?? "another room"}. Take it out of that room first.`;
      const others = fits.filter((/** @type {any} */ other) => chosen.has(other.id) && (!other.home_room_id || other.home_room_id === roomId));
      if (others.length >= ROOM_SECTIONS) return `Room ${room.room_number} already has ${ROOM_SECTIONS} sections, the most a room holds.`;
      const same = others.find((/** @type {any} */ other) => (section.level === "SHS" ? other.grade === section.grade : other.shift === section.shift));
      if (!same) return null;
      return section.level === "SHS" ? `Room ${room.room_number} already has a Grade ${section.grade} section (${same.name}). A room holds one Grade 11 and one Grade 12 section.` : `Room ${room.room_number} already has a ${SHIFT_LABELS[/** @type {keyof typeof SHIFT_LABELS} */ (section.shift)] ?? section.shift} section (${same.name}). A room holds one AM Session and one PM Session section.`;
    };
    const inRoom = new Set(fits.filter((/** @type {any} */ section) => section.home_room_id === roomId).map((/** @type {any} */ section) => section.id));
    const chosen = new Set(inRoom);
    const ui = { search: "", grade: "" };
    const list = h("div");
    const save = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "btn btn-primary" }));
    const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Section or adviser", "aria-label": "Search sections", oninput: onSearch((value) => { ui.search = value; drawList(); }) }));
    const grades = [...new Set(fits.map((/** @type {any} */ section) => section.grade))].sort((a, b) => a - b);

    const drawList = () => {
      replace(save, icon("check"), "Add Section", h("span", { class: "ml-1 grid min-w-6 place-items-center rounded-full bg-white px-1.5 text-xs font-bold text-brand" }, String(chosen.size)));
      const words = ui.search.trim().toLowerCase();
      const shown = fits.filter((/** @type {any} */ section) => (!ui.grade || String(section.grade) === ui.grade) && (!words || `${section.label} ${section.adviser ?? ""}`.toLowerCase().includes(words)));
      replace(
        list,
        shown.length === 0
          ? h("p", { class: "p-6 text-center text-sm text-muted-foreground" }, fits.length ? "No section matches." : "No sections yet. Add them on the Sections page.")
          : h(
              "ul",
              { class: "divide-y" },
              shown.map((/** @type {any} */ section) => {
                const id = `room-section-${section.id}`;
                const reason = blockedReason(section);
                const box = /** @type {HTMLInputElement} */ (h("input", { id, type: "checkbox", class: "size-5 shrink-0 accent-[var(--brand)]", checked: chosen.has(section.id), disabled: !!reason, onchange: () => { if (box.checked) chosen.add(section.id); else chosen.delete(section.id); drawList(); } }));
                return h(
                  "li",
                  { class: "flex min-h-16 flex-wrap items-center gap-4 px-2 py-3" },
                  box,
                  h(
                    "label",
                    { htmlFor: id, class: "min-w-0 flex-1 cursor-pointer" },
                    h("span", { class: "flex flex-wrap items-center gap-2" }, h("span", { class: "font-semibold" }, section.name), h("span", { class: "badge bg-brand text-white" }, `Grade ${section.grade}`)),
                    h("span", { class: "block text-small text-muted-foreground" }, [section.track, section.strand, section.adviser ? `Adviser: ${section.adviser}` : null].filter(Boolean).join(" · ") || "No adviser yet"),
                    reason ? h("span", { class: "block text-small text-warning" }, reason) : null,
                  ),
                  h("span", { class: "flex items-center gap-2 text-sm" }, h("span", { class: "size-2 rounded-full bg-success", "aria-hidden": "true" }), SHIFT_LABELS[/** @type {keyof typeof SHIFT_LABELS} */ (section.shift)] ?? section.shift),
                );
              }),
            ),
      );
    };

    save.onclick = async () => {
      // Sections taken out first, so the room has space for the ones put in.
      const changed = fits.filter((/** @type {any} */ section) => chosen.has(section.id) !== inRoom.has(section.id)).sort((/** @type {any} */ a, /** @type {any} */ b) => Number(chosen.has(a.id)) - Number(chosen.has(b.id)));
      if (changed.length === 0) {
        navigate("/plotter");
        return;
      }
      setBusy(save, true, "Saving...");
      try {
        for (const section of changed) await api(`/sections/${section.id}/room`, { method: "PUT", body: { room_id: chosen.has(section.id) ? roomId : null } });
        invalidate(["records"]);
        invalidate(["terms"]);
        toast.success(`Room ${room.room_number} now has ${chosen.size} ${chosen.size === 1 ? "section" : "sections"}.`);
        navigate("/plotter");
      } catch (error) {
        toast.error(error);
        setBusy(save, false);
      }
    };

    const current = fits.filter((/** @type {any} */ section) => inRoom.has(section.id));
    replace(
      container,
      h(
        "div",
        { class: "space-y-6 p-4 sm:p-6" },
        h("nav", { "aria-label": "Breadcrumb", class: "flex flex-wrap items-center gap-1 text-sm text-muted-foreground" }, h("a", { href: "/plotter", class: "inline-flex min-h-11 items-center px-1 hover:text-brand" }, "Schedule Plotter"), " · ", h("span", { class: "text-brand", "aria-current": "page" }, `Room ${room.room_number}`)),
        h(
          "header",
          { class: "flex flex-wrap items-start justify-between gap-4 border-b pb-4" },
          h("div", { class: "flex items-start gap-4" }, h("span", { class: "grid size-14 place-items-center rounded-xl bg-brand-soft text-brand", "aria-hidden": "true" }, icon("building", "size-7")), h("div", null, h("h1", { class: "text-2xl font-bold text-accent" }, `Room ${room.room_number}${room.room_name ? ` – ${room.room_name}` : ""}`), h("p", { class: "text-sm text-muted-foreground" }, building.name))),
          h("a", { href: "/plotter", class: "btn btn-outline" }, icon("arrow-left"), "Back to the rooms"),
        ),
        h("p", { class: "flex flex-wrap items-center gap-2 text-sm" }, h("span", null, `${current.length} ${current.length === 1 ? "Section" : "Sections"}:`), current.length ? current.map((/** @type {any} */ section) => h("span", { class: "rounded-full bg-surface-muted px-3 py-1 font-medium" }, section.label)) : h("span", { class: "text-muted-foreground" }, "none yet")),
        h("div", null, h("h2", { class: "text-xl font-semibold" }, "Grade Level and Section List"), h("p", { class: "text-sm text-muted-foreground" }, "Tick the sections held in this classroom.")),
        h(
          "section",
          { class: "card space-y-3 p-4 sm:p-6", "aria-label": "Sections" },
          h(
            "div",
            { class: "flex flex-wrap items-end gap-3" },
            h("div", { class: "relative min-w-0 flex-1 sm:max-w-sm" }, h("span", { class: SEARCH }, icon("search")), searchInput),
            grades.length > 1 ? h("div", { class: "w-44" }, searchableSelect({ label: "Grade", value: ui.grade, options: [{ value: "", label: "All grades" }, ...grades.map((grade) => ({ value: String(grade), label: `Grade ${grade}` }))], onChange: (value) => { ui.grade = String(value ?? ""); drawList(); } })) : null,
            h("div", { class: "sm:ml-auto" }, save),
          ),
          list,
        ),
      ),
    );
    drawList();
  } catch (error) {
    replace(container, h("p", { role: "alert", class: "p-6 text-danger" }, errorMessage(error)));
  }
}
