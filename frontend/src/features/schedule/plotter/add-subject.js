// @ts-check
/**
 * "+ Add subjects" from the class dialog: gives the section its subjects for the term, without
 * teachers (Schedule Plotter step 2, Nov 29, 2026); each subject's teacher is chosen in step 3.
 */
import { assignTeacher, getSectionLoading } from "@/api/teacher-loading.js";
import { openFormDialog } from "@/components/form-dialog.js";
import { toast } from "@/components/toast.js";
import { termState } from "@/state/term.js";

/**
 * Opens the form. When a subject is added, onAdded gets its subject id after the form closes.
 * @param {{ termId: number, section: { id: number, label: string }, onAdded: (subjectId: number) => void, onNoneLeft: (message: string) => void }} props
 */
export async function openAddSubject({ termId, section, onAdded, onNoneLeft }) {
  /** @type {import("@/api/teacher-loading.js").SectionLoading} */
  let data;
  try {
    data = await getSectionLoading(termId, section.id);
  } catch (error) {
    toast.error(error);
    return;
  }
  if (data.addable.length === 0) {
    onNoneLeft(`There is no subject left to add to ${section.label}. Add the subject's name on the Subjects page (step 2) first.`);
    return;
  }

  /** @type {number | null} */
  let addedSubjectId = null;
  // Step 2 of the Schedule Plotter (Nov 29, 2026): only the subjects; their teachers come in step 3.
  openFormDialog({
    title: `Add subjects to ${section.label}`,
    description: `For ${termState.term?.name ?? "this term"}. Their teachers are chosen in step 3 (Assign Teacher).`,
    fields: [
      { name: "subject_ids", label: "Subjects", type: "multi", required: true, value: [], options: data.addable.filter((item) => !/home\s*room|^hgp$/i.test(item.name)).map((item) => ({ value: item.id, label: item.name })), help: "Tap every subject this section takes. Not listed? Add its name on the Subjects page first." },
    ],
    submitLabel: "Add subjects",
    onSubmit: async (values) => {
      const ids = /** @type {number[]} */ (values.subject_ids).map(Number);
      for (const subjectId of ids) await assignTeacher(termId, section.id, subjectId, null);
      addedSubjectId = ids[0] ?? null;
      return ids.length === 1 ? `${data.addable.find(({ id }) => id === ids[0])?.name} was added to ${section.label}.` : `${ids.length} subjects were added to ${section.label}.`;
    },
    onClose: () => {
      if (addedSubjectId !== null) onAdded(addedSubjectId);
    },
  });
}
