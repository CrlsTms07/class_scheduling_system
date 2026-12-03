// @ts-check
/**
 * One way to add or edit any record: a centered dialog (UI requirement 2) built from a list of
 * fields. Dropdowns are searchable (UI requirement 3), times are 12-hour (UI requirement 5),
 * every field shows its own error, and the API's errors appear beside the field they are about.
 * Delete asks first and says what will be lost; a record that cannot be deleted says why.
 */
import { h, uid } from "@/lib/dom.js";
import { ApiError } from "@/api/client.js";
import { confirmAction, openDialog, setBusy } from "./dialog.js";
import { icon } from "./icons.js";
import { searchableSelect } from "./searchable-select.js";
import { timePicker } from "./time-picker.js";
import { dateInput } from "./date-input.js";
import { toast } from "./toast.js";

/**
 * @typedef {object} FieldSpec
 * @property {string} name
 * @property {string} label
 * @property {"text" | "email" | "number" | "date" | "textarea" | "select" | "checkbox" | "time" | "multi"} [type]
 * @property {any} [value]
 * @property {boolean} [required]
 * @property {(values: Record<string, any>) => boolean} [requiredWhen]  required only in some cases (like a Senior High section's track)
 * @property {(values: Record<string, any>) => boolean} [shownWhen]  shown only in some cases (like a track for Senior High sections only); hidden, it is not checked
 * @property {string} [help]
 * @property {{ value: string | number, label: string, hint?: string, disabled?: boolean }[]} [options]  for select and multi
 * @property {number} [min]
 * @property {number} [max]
 * @property {boolean} [wide]  takes the whole row on wide screens
 * @property {boolean} [disabled]
 * @property {(value: any, values: Record<string, any>) => string | null} [check]  an extra rule
 * @property {(typed: string) => Promise<{ value: string | number, label: string } | null>} [onCreate]  select: adds what was typed (null: cancelled)
 * @property {false} [createdMessage]  select: onCreate shows its own message, so no "was added" here
 * @property {boolean} [localCreate]  select: what was typed is only used in this form (saved with it), so no "was added" message
 * @property {(option: { value: string | number, label: string }, name: string) => Promise<void>} [onRename]  select: renames a choice in the list
 * @property {(option: { value: string | number, label: string }) => Promise<void>} [onDelete]  select: deletes a choice from the list
 * @property {(values: Record<string, any>) => { value: string | number, label: string, hint?: string }[]} [optionsFor]
 *   select: its choices follow other fields (like departments of the chosen Junior or Senior High)
 *
 * @typedef {object} FormOptions
 * @property {string} title
 * @property {string} [description]
 * @property {FieldSpec[]} fields
 * @property {string} submitLabel
 * @property {(values: Record<string, any>) => Promise<string | void>} onSubmit  returns the success message
 * @property {{ label: string, message: string, run: () => Promise<string | void>, blockedReason?: string | null }} [remove]
 * @property {import("@/lib/dom.js").Child} [extra]  more content under the fields
 * @property {() => void} [onClose]  called when the form closes, saved or not
 */

/**
 * Builds one field. Returns its element, how to read it, and how to show an error on it.
 * @param {FieldSpec} spec
 * @param {() => void} [onEdit]  called whenever the user changes the field, so it can be checked at once
 */
export function buildField(spec, onEdit = () => {}) {
  const id = uid(spec.name);
  const error = h("p", {
    id: `${id}-error`,
    class: "field-error",
    hidden: true,
    role: "alert",
  });
  const label = (/** @type {string} */ forId) =>
    h(
      "label",
      { class: "field-label", htmlFor: forId },
      spec.label,
      spec.required || spec.requiredWhen || spec.type === "checkbox"
        ? null
        : h(
            "span",
            { class: "font-normal text-muted-foreground" },
            " (optional)",
          ),
    );
  const help = spec.help ? h("p", { class: "field-help" }, spec.help) : null;
  /** @type {() => any} */
  let read;
  /** @type {(options: { value: string | number, label: string }[]) => void} */
  let setOptions = () => {};
  /** @type {HTMLElement} */
  let element;

  if (spec.type === "select") {
    let choices = spec.options ?? [];
    const select = searchableSelect({
      label: spec.label + (spec.required || spec.requiredWhen ? "" : " (optional)"),
      options: choices,
      value: spec.value ?? "",
      help: spec.help,
      disabled: spec.disabled,
      onChange: () => onEdit(),
      create: spec.onCreate
        ? {
            label: (typed) =>
              spec.localCreate ? `Use "${typed}"` : `Add "${typed}"`,
            run: async (typed) => {
              try {
                const option =
                  await /** @type {NonNullable<FieldSpec["onCreate"]>} */ (
                    spec.onCreate
                  )(typed);
                if (!option) return;
                choices = [...choices, option];
                select.setOptions(choices);
                select.setValue(option.value);
                onEdit();
                if (!spec.localCreate && spec.createdMessage !== false)
                  toast.success(`${option.label} was added.`);
              } catch (error) {
                toast.error(error);
              }
            },
          }
        : undefined,
      manage: spec.onRename && spec.onDelete
        ? {
            rename: async (option, name) => {
              await /** @type {NonNullable<FieldSpec["onRename"]>} */ (spec.onRename)(option, name);
              choices = choices.map((item) => (String(item.value) === String(option.value) ? { ...item, label: name } : item));
              select.setOptions(choices);
              toast.success(`${option.label} is now ${name}.`);
            },
            remove: async (option) => {
              await /** @type {NonNullable<FieldSpec["onDelete"]>} */ (spec.onDelete)(option);
              choices = choices.filter((item) => String(item.value) !== String(option.value));
              select.setOptions(choices);
              toast.success(`${option.label} was deleted.`);
            },
          }
        : undefined,
    });
    read = () => select.getValue();
    setOptions = (/** @type {{ value: string | number, label: string }[]} */ next) => {
      choices = next;
      select.setOptions(next);
      if (!next.some((option) => String(option.value) === String(select.getValue()))) select.setValue("");
    };
    element = h("div", null, select, error);
  } else if (spec.type === "multi") {
    // Several choices, as toggle buttons (grade levels, days).
    const chosen = new Set((spec.value ?? []).map(String));
    const group = h(
      "div",
      {
        role: "group",
        "aria-label": spec.label,
        class: "flex flex-wrap gap-2",
      },
      (spec.options ?? []).map((option) => {
        const button = h(
          "button",
          {
            type: "button",
            "aria-pressed": String(chosen.has(String(option.value))),
            class: `btn border ${chosen.has(String(option.value)) ? "border-brand bg-brand text-white" : "bg-surface"}`,
            disabled: spec.disabled,
            onclick: () => {
              const key = String(option.value);
              if (chosen.has(key)) chosen.delete(key);
              else chosen.add(key);
              button.setAttribute("aria-pressed", String(chosen.has(key)));
              button.className = `btn border ${chosen.has(key) ? "border-brand bg-brand text-white" : "bg-surface"}`;
              onEdit();
            },
          },
          option.label,
        );
        return button;
      }),
    );
    read = () =>
      (spec.options ?? [])
        .filter((option) => chosen.has(String(option.value)))
        .map((option) => option.value);
    element = h(
      "fieldset",
      { class: "space-y-2" },
      h("legend", { class: "field-label" }, spec.label),
      group,
      help,
      error,
    );
  } else if (spec.type === "checkbox") {
    const box = /** @type {HTMLInputElement} */ (
      h("input", {
        id,
        type: "checkbox",
        checked: !!spec.value,
        disabled: spec.disabled,
        class: "mt-0.5 size-5 shrink-0 accent-[var(--brand)]",
        onchange: () => onEdit(),
      })
    );
    read = () => box.checked;
    element = h(
      "div",
      { class: "space-y-1" },
      h(
        "div",
        { class: "flex min-h-11 items-start gap-3" },
        box,
        h("label", { htmlFor: id, class: "text-sm" }, spec.label),
      ),
      help,
      error,
    );
  } else if (spec.type === "time") {
    const picker = timePicker({
      label: spec.label,
      value: spec.value ?? null,
      onChange: () => onEdit(),
    });
    read = () => picker.getValue();
    element = h("div", null, picker, help, error);
  } else if (spec.type === "date") {
    // Typed or picked as mm/dd/yyyy on every browser (Nov 26, 2026); the value stays yyyy-mm-dd.
    const box = dateInput({ id, value: spec.value ?? "", label: spec.label, disabled: spec.disabled, describedBy: `${id}-error`, onChange: () => onEdit() });
    read = () => (box.isIncomplete() ? null : box.getValue());
    element = h("div", { class: "space-y-1" }, label(id), box, help ?? h("p", { class: "field-help" }, "mm/dd/yyyy"), error);
  } else if (spec.type === "textarea") {
    const area = /** @type {HTMLTextAreaElement} */ (
      h("textarea", {
        id,
        rows: 3,
        class: "input py-2",
        disabled: spec.disabled,
        "aria-describedby": `${id}-error`,
        oninput: () => onEdit(),
      })
    );
    area.value = spec.value ?? "";
    read = () => area.value.trim();
    element = h("div", { class: "space-y-1" }, label(id), area, help, error);
  } else {
    const input = /** @type {HTMLInputElement} */ (
      h("input", {
        id,
        type: spec.type ?? "text",
        class: "input",
        min: spec.min,
        max: spec.max,
        disabled: spec.disabled,
        inputMode: spec.type === "number" ? "numeric" : undefined,
        "aria-describedby": `${id}-error`,
        oninput: () => onEdit(),
      })
    );
    input.value =
      spec.value === null || spec.value === undefined ? "" : String(spec.value);
    read = () =>
      spec.type === "number"
        ? input.value.trim() === ""
          ? null
          : Number(input.value)
        : input.value.trim();
    element = h("div", { class: "space-y-1" }, label(id), input, help, error);
  }

  if (spec.wide) element.classList.add("sm:col-span-2");

  return {
    element,
    read,
    setOptions: (/** @type {{ value: string | number, label: string }[]} */ next) => setOptions(next),
    /** @param {string | null} message */
    setError: (message) => {
      error.textContent = message ?? "";
      error.hidden = !message;
    },
  };
}

/**
 * Opens the form. Resolves when it closes.
 * @param {FormOptions} options
 */
export function openFormDialog({
  title,
  description,
  fields,
  submitLabel,
  onSubmit,
  remove,
  extra,
  onClose,
}) {
  const isTwo = fields.length > 5;
  /** Fields the user has changed: they are checked at once, the others only when Save is pressed. */
  const touched = new Set();
  /** @type {{ spec: FieldSpec, element: HTMLElement, read: () => any, setError: (message: string | null) => void, setOptions: (options: any[]) => void }[]} */
  const built = [];
  /** Selects whose choices follow other fields get their choices again. */
  const follow = (/** @type {string | null} */ changed) => {
    /** @type {Record<string, any>} */
    const values = {};
    for (const item of built) values[item.spec.name] = item.read();
    for (const item of built) if (item.spec.optionsFor && item.spec.name !== changed) item.setOptions(item.spec.optionsFor(values));
    for (const item of built) if (item.spec.shownWhen) item.element.hidden = !item.spec.shownWhen(values);
  };
  for (const spec of fields) {
    const item = {
      spec,
      ...buildField(spec, () => {
        touched.add(spec.name);
        follow(spec.name);
        check(false);
      }),
    };
    built.push(item);
  }
  follow(null);
  const formError = h("p", {
    class:
      "rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger",
    role: "alert",
    hidden: true,
  });
  const submit = /** @type {HTMLButtonElement} */ (
    h(
      "button",
      { type: "button", class: "btn btn-primary", onclick: () => save() },
      submitLabel,
    )
  );

  /**
   * Checks the fields: required ones and each field's own rule (which may look at other fields, like
   * "the end is after the start"). While editing, only touched fields show a message; Save checks all.
   * @param {boolean} all
   */
  const check = (all) => {
    /** @type {Record<string, any>} */
    const values = {};
    for (const item of built) values[item.spec.name] = item.read();
    let firstBad = null;
    for (const item of built) {
      const value = values[item.spec.name];
      if (item.spec.shownWhen && !item.spec.shownWhen(values)) {
        item.setError(null);
        continue;
      }
      const isEmpty =
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0);
      const problem =
        ((item.spec.required || item.spec.requiredWhen?.(values)) && item.spec.type !== "checkbox" && isEmpty
          ? `${item.spec.label} is required`
          : null) ??
        item.spec.check?.(value, values) ??
        null;
      if (all || touched.has(item.spec.name)) item.setError(problem);
      if (problem && !firstBad) firstBad = item;
    }
    return { values, firstBad };
  };

  const save = async () => {
    formError.hidden = true;
    for (const item of built) touched.add(item.spec.name);
    const { values, firstBad } = check(true);
    if (firstBad) {
      firstBad.element.querySelector("input, button, textarea");
      return;
    }
    setBusy(submit, true);
    try {
      const message = await onSubmit(values);
      toast.success(message || "Saved.");
      close();
    } catch (error) {
      setBusy(submit, false);
      let placed = false;
      if (error instanceof ApiError && error.status === 422) {
        for (const [name, messages] of Object.entries(error.errors ?? {})) {
          const item = built.find(
            ({ spec }) =>
              spec.name === name || name.startsWith(`${spec.name}.`),
          );
          if (item) {
            item.setError(messages[0]);
            placed = true;
          }
        }
      }
      if (!placed) {
        formError.textContent =
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.";
        formError.hidden = false;
      }
      // A check of the form itself (a plain Error) is already shown above; only a server answer
      // also gets a toast, so no misleading "check your connection" appears (Nov 22, 2026).
      if (error instanceof ApiError) toast.error(error);
    }
  };

  const deleteButton = remove
    ? h(
        "button",
        {
          type: "button",
          class: "btn btn-outline text-danger sm:mr-auto",
          disabled: !!remove.blockedReason,
          title: remove.blockedReason ?? undefined,
          onclick: async () => {
            const isSure = await confirmAction({
              title: `${remove.label}?`,
              message: remove.message,
              confirmLabel: `Yes, ${remove.label.toLowerCase()}`,
            });
            if (!isSure) return;
            try {
              toast.success((await remove.run()) || "Deleted.");
              close();
            } catch (error) {
              toast.error(error);
            }
          },
        },
        icon("trash"),
        remove.label,
      )
    : null;

  const { close } = openDialog({
    title,
    description,
    size: isTwo ? "lg" : "md",
    onClose,
    body: h(
      "div",
      { class: "space-y-4" },
      formError,
      h(
        "div",
        { class: `grid gap-4 ${isTwo ? "sm:grid-cols-2" : ""}` },
        built.map(({ element }) => element),
      ),
      extra ?? null,
      remove?.blockedReason
        ? h(
            "p",
            { class: "field-help" },
            `It cannot be deleted: ${remove.blockedReason}`,
          )
        : null,
    ),
    footer: [
      deleteButton,
      h(
        "button",
        { type: "button", class: "btn btn-outline", onclick: () => close() },
        "Cancel",
      ),
      submit,
    ],
  });
}
