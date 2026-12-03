// @ts-check
/**
 * Step 4 of the setup: Rooms & Buildings (after Sections since Nov 25, 2026; a room can also be added from the section form). Junior High and Senior High keep their own buildings;
 * a shared building (gym, library) is changed by the Admin only (team decision, Nov 13, 2026).
 */
import { h, replace, onSearch } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, pageHeader } from "@/components/page-header.js";
import { errorMessage } from "@/api/client.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { watch } from "@/state/cache.js";
import { session } from "@/state/session.js";
import { termState } from "@/state/term.js";
import { setupGate } from "@/components/setup-gate.js";

/** @type {import("@/router.js").RenderPage} */
export async function render(container) {
  const isAdmin = session.user?.role === "super_admin";
  const content = h("div", { class: "space-y-5" }, skeletonList(3));
  // "Used by": who holds classes in a building (team decision, Nov 21, 2026: kept, with a clearer name).
  const usedByOptions = [{ value: "JHS", label: "Junior High" }, { value: "SHS", label: "Senior High" }, { value: "BOTH", label: "Both (shared, like a gym or library)" }];
  /** @type {any[]} */
  let known = [];
  const sameName = (/** @type {string} */ a, /** @type {string} */ b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const gate = await setupGate("buildings");
  const buildingForm = (/** @type {any} */ building = null) =>
    openFormDialog({
      title: building ? `Edit ${building.name}` : "Add a building",
      fields: [
        { name: "name", label: "Building Name", required: true, value: building?.name, check: (value) => (known.some((other) => other.id !== building?.id && sameName(other.name, value)) ? `${value.trim()} is already in the list.` : null) },
        ...(isAdmin ? [{ name: "department", label: "Used by", type: /** @type {const} */ ("select"), required: true, value: building ? (building.department ?? "BOTH") : "", options: usedByOptions, help: "Who holds classes here. The Junior High Chairperson sees only Junior High and shared buildings; the Senior High Master Teacher sees only Senior High and shared ones." }] : []),
      ],
      submitLabel: building ? "Save changes" : "Add building",
      onSubmit: async (values) => {
        const body = isAdmin ? { name: values.name.trim(), department: values.department === "BOTH" ? null : values.department } : { name: values.name.trim() };
        await changeRecord(building ? `/buildings/${building.id}` : "/buildings", building ? "PUT" : "POST", body);
        return building ? `${values.name} was saved.` : `${values.name} was added.`;
      },
      remove: building ? { label: "Delete this building", message: `This deletes ${building.name}. Its rooms must be deleted first.`, run: async () => { await changeRecord(`/buildings/${building.id}`, "DELETE"); return `${building.name} was deleted.`; } } : undefined,
    });

  const roomForm = async (/** @type {any} */ building, /** @type {any} */ room = null) => {
    // In charge from the teachers list (Dec 3, 2026); empty means the advisers of the room's sections.
    const teachers = termState.term ? await getRecords(`/terms/${termState.term.id}/teachers`) : [];
    const teacherOptions = teachers.map((/** @type {any} */ teacher) => ({ value: teacher.id, label: teacher.printed_name ?? `${teacher.first_name} ${teacher.last_name}` }));
    const twoInCharge = building.department !== "JHS";
    return openFormDialog({
      title: room ? `Edit room ${room.room_number}` : `Add a room to ${building.name}`,
      fields: [
        { name: "room_number", label: "Room number", required: true, value: room?.room_number, check: (value) => ((building.rooms ?? []).some((/** @type {any} */ other) => other.id !== room?.id && sameName(String(other.room_number), String(value))) ? `${building.name} already has room ${String(value).trim()}.` : null) },
        { name: "room_name", label: "Room Name", value: room?.room_name, help: "Like Computer Laboratory, Science Laboratory, Culinary Room." },
        { name: "capacity", label: "Capacity", type: "number", min: 1, max: 200, value: room?.capacity, help: "How many students fit" },
        { name: "in_charge_id", label: "In charge", type: /** @type {const} */ ("select"), value: room?.in_charge_id ?? "", options: teacherOptions, help: `Leave it empty to use the ${twoInCharge ? "advisers" : "adviser"} of the room's ${twoInCharge ? "sections" : "section"}${room?.in_charge && !room.in_charge_id ? ` (now: ${room.in_charge})` : ""}. For a lab, choose its lab manager.` },
        ...(twoInCharge ? [{ name: "in_charge_2_id", label: "Second in charge", type: /** @type {const} */ ("select"), value: room?.in_charge_2_id ?? "", options: teacherOptions, help: "In Senior High, like the adviser of the Grade 12 section in the room.", check: (/** @type {any} */ value, /** @type {any} */ values) => (value && String(value) === String(values.in_charge_id) ? "Choose two different teachers." : null) }] : []),
        { name: "is_lab", label: "Laboratory or special room", type: "checkbox", value: room?.is_lab ?? false, help: "Like a Computer Laboratory or Culinary Room: no section's classroom; sections go there for some classes, chosen in step 2 of the Schedule Plotter." },
        { name: "is_active", label: "In use", type: "checkbox", value: room ? room.is_active : true, help: "Rooms not in use are not offered on schedules." },
      ],
      submitLabel: room ? "Save changes" : "Add room",
      onSubmit: async (values) => {
        const id = (/** @type {any} */ value) => (value === "" || value === null || value === undefined ? null : Number(value));
        const body = { ...values, room_name: values.room_name || null, in_charge_id: id(values.in_charge_id), in_charge_2_id: twoInCharge ? id(values.in_charge_2_id) : null };
        await changeRecord(room ? `/rooms/${room.id}` : `/buildings/${building.id}/rooms`, room ? "PUT" : "POST", body);
        return `Room ${values.room_number} was ${room ? "saved" : "added"}.`;
      },
      remove: room ? { label: "Delete this room", message: `This deletes room ${room.room_number} of ${building.name}.`, blockedReason: room.cannot_delete_reason, run: async () => { await changeRecord(`/rooms/${room.id}`, "DELETE"); return `Room ${room.room_number} was deleted.`; } } : undefined,
    });
  };

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "building", title: "Rooms & Buildings", description: "The buildings and rooms classes are held in.", crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Rooms & Buildings" }], actions: h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => buildingForm() }, icon("plus"), "Add building") }),
      gate.notice,
      content,
    ),
  );

  // A search on every setup page (team decision, Nov 29, 2026): building, room or person in charge.
  // Junior High and Senior High buttons (Nov 30, 2026): a shared building shows in both.
  const ui = { search: "", level: "" };
  const searchInput = /** @type {HTMLInputElement} */ (h("input", { type: "search", class: "input pl-10", placeholder: "Building, room or person in charge", "aria-label": "Search rooms and buildings", oninput: onSearch((value) => { ui.search = value; draw(); }) }));

  const draw = async () => {
    try {
      const all = await getRecords("/buildings");
      known = all;
      const words = ui.search.trim().toLowerCase();
      const roomText = (/** @type {any} */ room) => `room ${room.room_number} ${room.room_name ?? ""} ${room.in_charge ?? ""}`.toLowerCase();
      // A building matching by name shows all its rooms; otherwise only its matching rooms.
      const ofLevel = all.filter((/** @type {any} */ building) => !ui.level || !building.department || building.department === ui.level);
      const buildings = !words ? ofLevel : ofLevel
        .map((/** @type {any} */ building) => (building.name.toLowerCase().includes(words) ? building : { ...building, rooms: building.rooms.filter((/** @type {any} */ room) => roomText(room).includes(words)) }))
        .filter((/** @type {any} */ building) => building.name.toLowerCase().includes(words) || building.rooms.length > 0);
      const rooms = all.flatMap((/** @type {any} */ building) => building.rooms);
      const tile = (/** @type {string} */ label, /** @type {number} */ value) => h("div", { class: "card p-4" }, h("p", { class: "text-small text-muted-foreground" }, label), h("p", { class: "text-2xl font-bold text-accent" }, String(value)));
      replace(
        content,
        h(
          "div",
          { class: "card flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between" },
          h("div", { role: "group", "aria-label": "Department", class: "flex flex-wrap gap-2" }, [["", "All"], ["JHS", "Junior High"], ["SHS", "Senior High"]].map(([value, label]) => h("button", { type: "button", "aria-pressed": String(ui.level === value), class: `btn border ${ui.level === value ? "border-brand bg-brand text-white" : "bg-surface"}`, onclick: () => { ui.level = value; draw(); } }, label))),
          h("div", { class: "relative sm:w-96" }, h("span", { class: "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" }, icon("search")), searchInput),
        ),
        h("div", { class: "grid grid-cols-2 gap-3 lg:grid-cols-4" }, tile("Buildings", all.length), tile("Rooms", rooms.length), tile("In use", rooms.filter((/** @type {any} */ room) => room.is_active).length), tile("Seats (capacity)", rooms.reduce((/** @type {number} */ sum, /** @type {any} */ room) => sum + (room.capacity ?? 0), 0))),
        all.length > 0 && buildings.length === 0
          ? h("p", { class: "card p-4 text-sm text-muted-foreground" }, ui.search ? `Nothing matches "${ui.search}".` : "No building of this department yet.")
          : buildings.length === 0
          ? emptyState({ title: "No buildings yet", text: "Add your first building, then its rooms.", action: h("button", { type: "button", class: "btn btn-primary", disabled: !gate.ready, onclick: () => buildingForm() }, icon("plus"), "Add building") })
          : buildings.map((/** @type {any} */ building) => {
              const canEdit = building.can_edit !== false;
              return h(
                "section",
                { "aria-label": building.name, class: "card space-y-3 p-4" },
                h(
                  "div",
                  { class: "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" },
                  h("div", null, h("h2", { class: "text-lg font-semibold text-accent" }, building.name), h("p", { class: "text-small text-muted-foreground" }, `${building.department ? { JHS: "Junior High", SHS: "Senior High" }[/** @type {"JHS" | "SHS"} */ (building.department)] : "Shared by both"} · ${building.rooms.length} ${building.rooms.length === 1 ? "room" : "rooms"}`)),
                  canEdit
                    ? h("div", { class: "flex flex-wrap gap-2" }, h("button", { type: "button", class: "btn btn-outline", "aria-label": `Edit ${building.name}`, onclick: () => buildingForm(building) }, icon("pencil"), "Edit"), h("button", { type: "button", class: "btn btn-outline", onclick: () => roomForm(building) }, icon("plus"), "Add room"), h("a", { href: `/schedule/buildings/${building.id}`, class: "btn btn-quiet" }, "View floor plan"))
                    : h("p", { class: "text-small text-muted-foreground" }, "View only: changed by the Admin."),
                ),
                building.rooms.length === 0
                  ? h("p", { class: "text-sm text-muted-foreground" }, "No rooms yet.")
                  : h("ul", { class: "grid gap-2 sm:grid-cols-2 xl:grid-cols-3" }, building.rooms.map((/** @type {any} */ room) =>
                      h("li", { class: `flex items-start justify-between gap-2 rounded-lg border p-3 ${room.is_active ? "" : "opacity-70"}` },
                        h("div", { class: "min-w-0 text-sm" }, h("p", { class: "font-medium" }, `Room ${room.room_number}${room.room_name ? ` – ${room.room_name}` : ""}`), h("p", { class: "text-small text-muted-foreground" }, [room.capacity ? `${room.capacity} seats` : null, room.in_charge ? `In charge: ${room.in_charge}` : null, room.is_active ? null : "Not in use"].filter(Boolean).join(" · ") || "No details yet")),
                        canEdit ? h("button", { type: "button", class: "btn btn-outline shrink-0", "aria-label": `Edit room ${room.room_number} of ${building.name}`, onclick: () => roomForm(building, room) }, icon("pencil"), "Edit") : null,
                      ),
                    )),
              );
            }),
      );
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };

  const stop = watch(["records"], draw);
  await draw();
  return stop;
}
