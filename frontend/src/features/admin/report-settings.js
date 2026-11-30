// @ts-check
/**
 * Report Settings (Admin): the school profile printed on every form, each document's title and
 * control block, and the four signatories of each term (team decisions, Nov 21, 2026):
 * - The school's name, ID, region, division, address and logo are built into the system; the Admin
 *   only keeps the phone, email and Facebook page up to date. Nothing is uploaded.
 * - The signatories are the same 2×2 block on every form: Prepared by, Conforme (the section's
 *   adviser, filled in by the system), Recommending Approval and Approved by. Names and positions
 *   are typed here; none are written in code.
 */
import { h, replace } from "@/lib/dom.js";
import { icon } from "@/components/icons.js";
import { confirmAction, setBusy } from "@/components/dialog.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { skeletonList } from "@/components/loading.js";
import { emptyState, pageHeader } from "@/components/page-header.js";
import { toast } from "@/components/toast.js";
import { errorMessage } from "@/api/client.js";
import { changeRecord, getRecords } from "@/api/records.js";
import { invalidate, watch } from "@/state/cache.js";
import { termState } from "@/state/term.js";

const DOCUMENTS = [
  { report_type: "class_program", level: "JHS", title: "Class Program (JHS)", defaultTitle: "{level} GRADE {grade} – CLASS PROGRAM" },
  { report_type: "class_program", level: "SHS", title: "Class Program (SHS)", defaultTitle: "{level} GRADE {grade} – CLASS PROGRAM" },
  { report_type: "teacher_program", level: null, title: "Teacher Program", defaultTitle: "TEACHER PROGRAM" },
  { report_type: "room_schedule", level: null, title: "Room Schedule", defaultTitle: "ROOM SCHEDULE" },
];
const TABS = [["profile", "School profile"], ["documents", "Documents"], ["signatories", "Signatories"]];

/** @type {import("@/router.js").RenderPage} */
export async function render(container, { query, navigate }) {
  const tab = TABS.some(([key]) => key === query.get("tab")) ? String(query.get("tab")) : "profile";
  const term = termState.term;
  const content = h("div", { class: "space-y-4" }, skeletonList(3));
  const nullable = (/** @type {any} */ value) => (value === "" || value === undefined ? null : value);

  replace(
    container,
    h(
      "div",
      { class: "space-y-5 p-4 sm:p-6" },
      pageHeader({ icon: "file-cog", title: "Report Settings", description: "What every printed form shows: the school, the titles and the signatories.", crumbs: [{ label: "Home", to: "/dashboard" }, { label: "Report Settings" }] }),
      h("div", { role: "tablist", "aria-label": "Settings", class: "grid grid-cols-3 gap-1 rounded-xl bg-surface-muted p-1 sm:w-fit" }, TABS.map(([key, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(tab === key), class: `btn whitespace-normal px-2 leading-tight ${tab === key ? "bg-surface shadow-sm" : "text-muted-foreground"}`, onclick: () => navigate(`/report-settings?tab=${key}`) }, label))),
      content,
    ),
  );

  const profile = async () => {
    const settings = await getRecords("/report-settings");
    const school = settings.school;
    const edit = () =>
      openFormDialog({
        title: "School contact details",
        description: "The school's name, ID, region, division, address and logo are built into the system. Only these can change.",
        fields: [
          { name: "phone", label: "Phone", required: true, value: school.phone ?? "", help: "Like (046) 894-1463", check: (value) => (/^[0-9()+\-/ ]{7,}$/.test(value.trim()) ? null : "Write the phone number with digits, like (046) 894-1463.") },
          { name: "email", label: "Email", type: "email", required: true, value: school.email ?? "" },
          { name: "facebook_url", label: "Facebook page", required: true, value: school.facebook_url ?? "", wide: true, help: "The link of the school's page, like https://www.facebook.com/DepEdTayoERCIHS301179", check: (value) => (/^https?:\/\/(www\.|m\.)?facebook\.com\//i.test(value.trim()) ? null : "Use the link of the school's Facebook page, starting with https://www.facebook.com/") },
        ],
        submitLabel: "Save",
        onSubmit: async (values) => {
          await changeRecord("/school-profile", "PUT", { phone: values.phone.trim(), email: values.email.trim(), facebook_url: values.facebook_url.trim() });
          invalidate(["public"]);
          return "The school's contact details were saved.";
        },
      });
    const row = (/** @type {string} */ label, /** @type {string | null} */ value) => [h("dt", { class: "text-muted-foreground" }, label), h("dd", { class: "min-w-0 font-medium [overflow-wrap:anywhere]" }, value || "–")];
    replace(
      content,
      // The heading as it is printed on every form (Nov 22, 2026): the DepEd seal and the agency
      // first, then the region, division and school, like the official DepEd letterhead.
      h("section", { class: "card space-y-4 p-4", "aria-label": "Printed heading" },
        h("div", { class: "rounded-lg border bg-white px-3 py-4 text-center text-neutral-900" },
          h("img", { src: "/deped-logo.png", alt: "DepEd seal", class: "mx-auto size-20 rounded-full object-cover" }),
          h("p", { class: "mt-2 text-base leading-tight", style: { fontFamily: "UnifrakturMaguntia, serif" } }, "Republic of the Philippines"),
          h("p", { class: "text-2xl leading-tight sm:text-3xl", style: { fontFamily: "UnifrakturMaguntia, serif" } }, "Department of Education"),
          school.region ? h("p", { class: "mt-1 text-sm font-bold" }, school.region) : null,
          school.division ? h("p", { class: "text-sm font-bold uppercase" }, school.division) : null,
          h("p", { class: "text-sm font-bold uppercase" }, school.school_name),
          school.address ? h("p", { class: "text-sm font-bold uppercase" }, school.address) : null,
          h("hr", { class: "mt-3 border-neutral-900" }),
        ),
        h("p", { class: "text-small text-muted-foreground" }, "Built into the system: this heading is printed on every form. No upload is needed."),
        h("dl", { class: "grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" }, row("School ID", school.school_id)),
      ),
      h("section", { class: "card space-y-3 p-4" },
        h("div", { class: "flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between" },
          h("div", null, h("h2", { class: "font-semibold text-accent" }, "Contact details"), h("p", { class: "text-small text-muted-foreground" }, "Printed in the footer of the forms.")),
          h("button", { type: "button", class: "btn btn-primary", onclick: edit }, icon("pencil"), "Edit"),
        ),
        h("dl", { class: "grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" }, row("Phone", school.phone), row("Email", school.email), row("Facebook page", school.facebook_url)),
      ),
    );
  };

  const documents = async () => {
    const settings = await getRecords("/report-settings");
    replace(content, h("div", { class: "grid gap-4 lg:grid-cols-2" }, DOCUMENTS.map((document) => {
      const saved = settings.documents.find((/** @type {any} */ item) => item.report_type === document.report_type && item.level === document.level);
      const edit = () =>
        openFormDialog({
          title: document.title,
          description: "{level} and {grade} in the title are filled in for each form.",
          fields: [
            { name: "title_format", label: "Title", required: true, value: saved?.title_format ?? document.defaultTitle, wide: true },
            { name: "reference_note", label: "Reference note", value: saved?.reference_note ?? "", help: "Like DO 12, s. 2024", wide: true },
            { name: "doc_ref_code", label: "Doc. Ref. Code", value: saved?.doc_ref_code ?? "" },
            { name: "revision_no", label: "Rev.", value: saved?.revision_no ?? "" },
            { name: "effectivity_date", label: "Effectivity", type: "date", value: saved?.effectivity_date ?? "" },
          ],
          submitLabel: "Save",
          onSubmit: async (values) => {
            await changeRecord("/report-settings/documents", "PUT", { report_type: document.report_type, level: document.level, title_format: values.title_format, doc_ref_code: nullable(values.doc_ref_code), revision_no: nullable(values.revision_no), effectivity_date: nullable(values.effectivity_date), reference_note: nullable(values.reference_note) });
            return `${document.title} was saved.`;
          },
        });
      return h("section", { class: "card space-y-2 p-4" },
        h("div", { class: "flex items-start justify-between gap-2" }, h("h2", { class: "font-semibold text-accent" }, document.title), h("button", { type: "button", class: "btn btn-outline", "aria-label": `Edit ${document.title}`, onclick: edit }, icon("pencil"), "Edit")),
        h("dl", { class: "grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm" }, [["Title", saved?.title_format ?? document.defaultTitle], ["Reference", saved?.reference_note], ["Doc. Ref.", saved?.doc_ref_code], ["Rev.", saved?.revision_no], ["Effectivity", saved?.effectivity_date]].flatMap(([label, value]) => [h("dt", { class: "text-muted-foreground" }, label), h("dd", null, value || "–")])),
      );
    })));
  };

  const signatories = async () => {
    if (!term) {
      replace(content, emptyState({ title: "No school year yet", text: "Signatories are kept per term. Start a school year first." }));
      return;
    }
    const list = await getRecords(`/terms/${term.id}/signatories`);
    // Each department's official form has its own block (team decision, Nov 21, 2026).
    // "auto": filled in by the system (Conforme is the section's adviser), so it is not typed.
    /** @type {Record<"JHS" | "SHS", { title: string, note: string, slots: { key: string, label: string, example?: string, auto?: boolean }[] }>} */
    const BLOCKS = {
      JHS: { title: "Junior High Class Program", note: "A 2×2 block.", slots: [
        { key: "prepared_by", label: "Prepared by", example: "Head Teacher III" },
        { key: "conforme", label: "Conforme", auto: true },
        { key: "recommending_approval", label: "Recommending Approval", example: "School Principal II" },
        { key: "approved_by", label: "Approved by", example: "PSDS Cluster IV" },
      ] },
      SHS: { title: "Senior High Class Program", note: "A row of three.", slots: [
        { key: "prepared_by", label: "Prepared by", example: "Master Teacher I" },
        { key: "noted_by", label: "Noted by", example: "Assistant School Principal II - SHS" },
        { key: "approved_by", label: "Approved by", example: "School Principal" },
      ] },
    };
    const saved = (/** @type {"JHS" | "SHS"} */ level, /** @type {string} */ label) => list.find((/** @type {any} */ item) => item.level === level && item.label === label);
    const edit = (/** @type {"JHS" | "SHS"} */ level) => {
      const typed = BLOCKS[level].slots.filter((slot) => !slot.auto);
      openFormDialog({
        title: `Signatories · ${BLOCKS[level].title}`,
        description: level === "JHS" ? `For ${term.name}. Conforme is the section's class adviser, filled in by the system.` : `For ${term.name}.`,
        fields: typed.flatMap((slot) => [
          { name: `${slot.key}__name`, label: `${slot.label}: name`, required: true, value: saved(level, slot.label)?.name ?? "" },
          { name: `${slot.key}__position`, label: `${slot.label}: position`, required: true, value: saved(level, slot.label)?.position ?? "", help: `Like ${slot.example}` },
        ]),
        submitLabel: "Save signatories",
        onSubmit: async (values) => {
          const body = { level, ...Object.fromEntries(typed.map((slot) => [slot.key, { name: values[`${slot.key}__name`].trim(), position: values[`${slot.key}__position`].trim() }])) };
          await changeRecord(`/terms/${term.id}/signatories/slots`, "PUT", body);
          return `The ${level === "JHS" ? "Junior High" : "Senior High"} signatories of ${term.name} were saved.`;
        },
      });
    };
    const copyButton = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "btn btn-outline", onclick: async () => {
      if (!(await confirmAction({ title: "Use these for every term?", message: `The signatories of ${term.name} replace those of the other terms of S.Y. ${term.school_year.name}.`, confirmLabel: "Yes, copy them", danger: false }))) return;
      setBusy(copyButton, true, "Copying...");
      try {
        const reply = await changeRecord(`/terms/${term.id}/signatories/copy`, "POST");
        toast.success(`Copied to ${reply.data.terms} other ${reply.data.terms === 1 ? "term" : "terms"}.`);
      } catch (error) {
        toast.error(error);
      } finally {
        setBusy(copyButton, false);
      }
    } }, icon("copy"), "Use for every term"));
    const block = (/** @type {"JHS" | "SHS"} */ level) => {
      const { title, note, slots } = BLOCKS[level];
      const isSet = slots.filter((slot) => !slot.auto).every((slot) => saved(level, slot.label)?.name);
      return h("section", { class: "space-y-3", "aria-label": title },
        h("div", { class: "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" },
          h("div", null, h("h2", { class: "font-semibold text-accent" }, title), h("p", { class: "text-small text-muted-foreground" }, `${note} As it prints on the form.`)),
          h("button", { type: "button", class: "btn btn-primary", onclick: () => edit(level) }, icon("pencil"), isSet ? "Edit" : "Set the signatories"),
        ),
        h("div", { class: `grid gap-3 ${level === "JHS" ? "sm:grid-cols-2" : "sm:grid-cols-3"}` }, slots.map((slot) => {
          const item = saved(level, slot.label);
          return h("div", { class: "card space-y-1 p-4", role: "group", "aria-label": `${title}: ${slot.label}` },
            h("p", { class: "text-small text-muted-foreground" }, slot.label),
            slot.auto
              ? [h("p", { class: "font-semibold" }, "The section's class adviser"), h("p", { class: "text-sm text-muted-foreground" }, "Class Adviser · filled in by the system")]
              : item?.name
                ? [h("p", { class: "font-semibold uppercase" }, item.name), h("p", { class: "text-sm text-muted-foreground" }, item.position ?? "")]
                : h("p", { class: "text-sm text-danger" }, "Not set yet"),
          );
        })),
      );
    };
    replace(
      content,
      h("div", { class: "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" },
        h("p", { class: "text-sm text-muted-foreground" }, `Signatories of ${term.name}, S.Y. ${term.school_year.name}. Each department's Class Program has its own.`),
        list.length ? copyButton : null,
      ),
      block("JHS"),
      block("SHS"),
    );
  };

  const panels = { profile, documents, signatories };
  const draw = async () => {
    try {
      await panels[/** @type {keyof typeof panels} */ (tab)]();
    } catch (error) {
      replace(content, h("p", { role: "alert", class: "text-danger" }, errorMessage(error)));
    }
  };
  const stop = watch(["records"], draw);
  await draw();
  return stop;
}
