// @ts-check
/**
 * Small helpers to build the screen with plain JavaScript, without a framework.
 * Every page and component is a function that returns DOM elements made with h().
 */

/**
 * @typedef {string | number | Node | null | undefined | false | any[]} Child (a list may hold more children)
 * @typedef {Record<string, any>} Props
 */

/**
 * Makes an element. Example: h("button", { class: "btn btn-primary", onclick: save }, "Save").
 * - Props that start with "on" become event listeners (onclick, oninput...).
 * - class, id, type, value, checked, disabled, hidden and aria-* / data-* are set as attributes or properties.
 * - null, undefined and false props or children are left out, so conditions read naturally.
 *
 * @param {string} tag
 * @param {Props | null} [props]
 * @param {...Child} children
 * @returns {HTMLElement}
 */
export function h(tag, props = null, ...children) {
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;

    if (key.startsWith("on") && typeof value === "function") {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "class") {
      element.className = String(value);
    } else if (key === "style" && typeof value === "object") {
      Object.assign(element.style, value);
    } else if (key === "ref" && typeof value === "function") {
      value(element);
    } else if (key in element && !key.includes("-") && key !== "list" && key !== "form") {
      // Properties such as value, checked, disabled, hidden, htmlFor.
      /** @type {any} */ (element)[key] = value;
    } else {
      element.setAttribute(key, value === true ? "" : String(value));
    }
  }

  append(element, children);
  return element;
}

/**
 * Adds children to an element, skipping empty ones.
 * @param {Element | DocumentFragment} parent
 * @param {Child[]} children
 */
export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/**
 * Replaces everything inside an element.
 * @param {Element} parent
 * @param {...Child} children
 */
export function replace(parent, ...children) {
  // A field being typed in (like a search box drawn again with its results) keeps its focus and
  // caret, so typing never stops after each key (Nov 30, 2026). Building the new layout around the same
  // box already took it off the page (and its focus) before this runs, so the last typed-in field counts too.
  const active = document.activeElement;
  const isField = (/** @type {unknown} */ node) => node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;
  const field = isField(active) && parent.contains(active) ? /** @type {HTMLInputElement} */ (active) : (!isField(active) && lastField && !lastField.isConnected ? lastField : null);
  const caret = field ? [field.selectionStart, field.selectionEnd] : null;
  parent.replaceChildren();
  append(parent, children);
  // A box drawn anew (not the same element) takes over: same label, the text typed so far, the caret (Dec 2, 2026).
  const label = field?.getAttribute("aria-label") ?? null;
  const target = field && !field.isConnected ? (field.id ? parent.querySelector(`#${CSS.escape(field.id)}`) : label ? parent.querySelector(`[aria-label="${CSS.escape(label)}"]`) : null) : field;
  if (field && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && document.activeElement !== target) {
    if (target !== field) target.value = field.value;
    target.focus({ preventScroll: true });
    try {
      if (caret && caret[0] !== null) target.setSelectionRange(caret[0], caret[1]);
    } catch {
      // Some input types (number, email) have no caret to set.
    }
  }
}

/** The text field typed in last; forgotten when the user really leaves it (it is still on the page then). */
/** @type {HTMLInputElement | HTMLTextAreaElement | null} */
let lastField = null;
document.addEventListener("focusin", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) lastField = event.target;
});
document.addEventListener("focusout", () => {
  queueMicrotask(() => {
    if (lastField?.isConnected && document.activeElement !== lastField) lastField = null;
  });
});

/**
 * A text-only element, safe for any text from the API (it is never read as HTML).
 * @param {string} tag
 * @param {string} className
 * @param {string | number | null | undefined} text
 */
export function text(tag, className, text) {
  return h(tag, { class: className }, text ?? "");
}

/**
 * A unique id for labels and fields, like "field-12".
 * @param {string} [prefix]
 */
let counter = 0;
export function uid(prefix = "field") {
  counter += 1;
  return `${prefix}-${counter}`;
}


/**
 * A search box's input handler that waits until the typing stops (250 ms) before redrawing, so the
 * letters go in smoothly instead of the page redrawing on every one (Dec 2, 2026).
 * @param {(value: string) => void} update
 * @param {number} [wait]
 * @returns {(event: Event) => void}
 */
export function onSearch(update, wait = 250) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  return (event) => {
    const input = /** @type {HTMLInputElement} */ (event.target);
    clearTimeout(timer);
    timer = setTimeout(() => update(input.value), wait);
  };
}
