// @ts-check
/**
 * The Schedule (team decision, Nov 29, 2026): only to see the schedules, not to plot them (that is the
 * Schedule Plotter). Two tabs:
 * - Sections: Junior High (Grades 7–10) and Senior High (Grades 11–12), by grade; each opens its week.
 * - Rooms & Buildings: Junior High by room, and Senior High by building, with the sections that use
 *   each one Monday to Friday.
 */
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, noMatches, pageHeader } from "@/components/page-header.js";
import { errorMessage } from "@/api/client.js";
import { getScheduleMap, getSections } from "@/api/schedule.js";
import { watch } from "@/state/cache.js";
import { termState } from "@/state/term.js";
import { STATUS_COLORS, STATUS_LABELS } from "@/lib/schedule.js";
import { sectionsByGrade } from "@/lib/schedule-map.js";

/** @typedef {import("@/lib/schedule-map.js").SectionSummary} SectionSummary */
/** @typedef {import("@/lib/schedule-map.js").MapRoom} MapRoom */

const LEVELS = /** @type {const} */ ([["JHS", "Junior High", "Grades 7 to 10"], ["SHS", "Senior High", "Grades 11 and 12"]]);

/** @type {import("@/router.js").RenderPage} */
export async function render(container) {
  const term = termState.term;
  if (!term) {
    container.append(h("div", { class: "p-4 sm:p-6" }, emptyState({ title: "No school year yet", text: "The Admin starts a school year on the School Years page." })));
    return;
  }
  const ui = { tab: /** @type {"sections" | "places"} */ ("sections"), search: "" };
  const content = h("div", { class: "space-y-4" }, skeletonList(4));
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Section, adviser, room or building", "aria-label": "Search the schedules", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  /** @type {SectionSummary[]} */
  let sections = [];
  /** @type {import("@/lib/schedule-map.js").ScheduleMap | null} */
  let map = null;

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({
        icon: "table",
        title: "Schedule",
        description: `The schedules of ${term.name}, S.Y. ${term.school_year.name}: by section, and by room and building. Schedules are made in the Schedule Plotter.`,
        crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Schedule" }],
        actions: h("a", { href: "/plotter", class: "btn btn-primary" }, icon("calendar-plus"), "Schedule Plotter"),
      }),
      h(
        "div",
        { class: "card flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between" },
        h("div", { role: "tablist", "aria-label": "Show", class: "grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1 sm:w-96" }, [["sections", "Sections"], ["places", "Rooms & Buildings"]].map(([key, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(ui.tab === key), class: `btn ${ui.tab === key ? "bg-surface shadow-sm" : "text-muted-foreground"}`, "data-tab": key, onclick: () => { ui.tab = /** @type {any} */ (key); draw(); } }, label))),
        h("div", { class: "relative sm:w-96" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), searchInput),
      ),
      content,
    ),
  );

  /** @param {SectionSummary} section */
  const sectionLink = (section) =>
    h(
      "a",
      { href: `/schedule/sections/${section.id}`, class: "flex min-h-14 items-center justify-between gap-2 rounded-lg border bg-surface px-3 py-2 hover:border-brand hover:bg-brand-soft" },
      h("span", { class: "min-w-0" }, h("span", { class: "block text-sm font-medium" }, `Grade ${section.grade} – ${section.name}`), h("span", { class: "block text-small text-muted-foreground" }, `Adviser: ${section.adviser ?? "None yet"}`)),
      h("span", { class: "flex shrink-0 items-center gap-2" }, h("span", { class: `badge ${STATUS_COLORS[section.status]}` }, STATUS_LABELS[section.status]), h("span", { class: "text-small font-medium text-brand" }, "View")),
    );

  /** The sections using a room or building, as links. @param {SectionSummary[]} used */
  const sectionChips = (used) =>
    used.length === 0
      ? h("p", { class: "text-sm text-muted-foreground" }, "No classes yet.")
      : h("div", { class: "flex flex-wrap gap-2" }, used.map((section) => h("a", { href: `/schedule/sections/${section.id}`, class: "inline-flex min-h-11 items-center gap-1 rounded-lg bg-surface-muted px-3 text-sm font-medium hover:bg-brand-soft hover:text-brand" }, `G${section.grade} – ${section.name}`)));

  /** A Junior High room: the sections that have classes in it, Monday to Friday. @param {MapRoom} room @param {string} building */
  const roomCard = (room, building) =>
    h(
      "article",
      { class: "card flex flex-col gap-3 p-4" },
      h("div", { class: "min-w-0" },
        h("a", { href: `/schedule/rooms/${room.id}`, class: "inline-flex min-h-11 items-center font-semibold text-brand underline-offset-2 hover:underline" }, `Room ${room.room_number}`, room.room_name ? h("span", { class: "ml-1 font-normal text-muted-foreground" }, `– ${room.room_name}`) : null),
        h("p", { class: "text-small text-muted-foreground" }, building),
      ),
      h("p", { class: "text-small font-medium text-muted-foreground" }, "Sections, Monday to Friday"),
      sectionChips(room.sections.filter((section) => section.level === "JHS")),
    );

  /** A Senior High building: the sections with classes in its rooms, Monday to Friday. @param {{ id: number, name: string, rooms: MapRoom[] }} building */
  const buildingCard = (building) => {
    const used = [...new Map(building.rooms.flatMap((room) => room.sections).filter((section) => section.level === "SHS").map((section) => [section.id, section])).values()].sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name));
    return h(
      "article",
      { class: "card flex flex-col gap-3 p-4" },
      h("div", { class: "flex items-start justify-between gap-2" },
        h("div", { class: "min-w-0" }, h("a", { href: `/schedule/buildings/${building.id}`, class: "inline-flex min-h-11 items-center font-semibold text-brand underline-offset-2 hover:underline" }, building.name), h("p", { class: "text-small text-muted-foreground" }, `${building.rooms.length} ${building.rooms.length === 1 ? "room" : "rooms"}`)),
        icon("building", "size-5 text-muted-foreground"),
      ),
      h("p", { class: "text-small font-medium text-muted-foreground" }, "Sections, Monday to Friday"),
      sectionChips(used),
    );
  };

  const draw = () => {
    if (!map) return;
    const current = map;
    const words = ui.search.trim().toLowerCase();
    const matches = (/** @type {string} */ text) => !words || text.toLowerCase().includes(words);
    const clear = () => { ui.search = ""; searchInput.value = ""; draw(); };
    for (const button of container.querySelectorAll("[data-tab]")) {
      const isOn = /** @type {HTMLElement} */ (button).dataset.tab === ui.tab;
      button.setAttribute("aria-selected", String(isOn));
      button.className = `btn ${isOn ? "bg-surface shadow-sm" : "text-muted-foreground"}`;
    }

    if (sections.length === 0) {
      replace(content, emptyState({ title: "No sections yet", text: "Add the sections first, then make their schedules in the Schedule Plotter.", action: h("a", { href: "/sections", class: "btn btn-primary" }, icon("plus"), "Open Sections") }));
      return;
    }

    if (ui.tab === "sections") {
      const shown = sections.filter((section) => matches(`grade ${section.grade} ${section.name} ${section.adviser ?? ""}`));
      replace(
        content,
        shown.length === 0
          ? noMatches({ noun: "section", search: ui.search, onClear: clear })
          : LEVELS.filter(([level]) => shown.some((section) => section.level === level)).map(([level, label, grades]) =>
              h(
                "section",
                { class: "space-y-3", "aria-label": label },
                h("h2", { class: "flex flex-wrap items-baseline gap-2 text-lg font-semibold text-accent" }, label, h("span", { class: "text-small font-normal text-muted-foreground" }, grades)),
                sectionsByGrade(shown.filter((section) => section.level === level)).map((group) =>
                  h("div", { class: "space-y-2" }, h("h3", { class: "text-sm font-semibold" }, `Grade ${group.grade}`), h("div", { class: "grid gap-2 lg:grid-cols-2" }, group.sections.map(sectionLink))),
                ),
              ),
            ),
      );
      return;
    }

    // Rooms & Buildings: Junior High by room, Senior High by building (shared buildings in both).
    const buildingsFor = (/** @type {"JHS" | "SHS"} */ level) => current.buildings.filter((building) => (building.department ?? level) === level);
    const jhsRooms = buildingsFor("JHS").flatMap((building) => building.rooms.map((room) => ({ room, building: building.name }))).filter(({ room, building }) => matches(`room ${room.room_number} ${room.room_name ?? ""} ${building} ${room.sections.map((section) => section.name).join(" ")}`));
    const shsBuildings = buildingsFor("SHS").filter((building) => matches(`${building.name} ${building.rooms.flatMap((room) => room.sections.map((section) => section.name)).join(" ")}`));
    replace(
      content,
      jhsRooms.length === 0 && shsBuildings.length === 0
        ? words
          ? noMatches({ noun: "room or building", search: ui.search, onClear: clear })
          : emptyState({ title: "No rooms yet", text: "Add the buildings and rooms on the Rooms & Buildings page.", action: h("a", { href: "/buildings", class: "btn btn-outline" }, "Open Rooms & Buildings") })
        : [
            jhsRooms.length
              ? h("section", { class: "space-y-3", "aria-label": "Junior High rooms" }, h("h2", { class: "flex flex-wrap items-baseline gap-2 text-lg font-semibold text-accent" }, "Junior High", h("span", { class: "text-small font-normal text-muted-foreground" }, "by room")), h("div", { class: "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" }, jhsRooms.map(({ room, building }) => roomCard(room, building))))
              : null,
            shsBuildings.length
              ? h("section", { class: "space-y-3", "aria-label": "Senior High buildings" }, h("h2", { class: "flex flex-wrap items-baseline gap-2 text-lg font-semibold text-accent" }, "Senior High", h("span", { class: "text-small font-normal text-muted-foreground" }, "by building")), h("div", { class: "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" }, shsBuildings.map(buildingCard)))
              : null,
          ],
    );
  };

  const loadAll = async () => {
    try {
      [sections, map] = await Promise.all([getSections(term.id), getScheduleMap(term.id)]);
      draw();
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, `Could not load the schedules. ${errorMessage(error)}`));
    }
  };

  const stop = watch(["terms", term.id], loadAll);
  await loadAll();
  return stop;
}
