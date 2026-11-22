// The small form that opens under an action button: a plain "are you sure?" for taking a tool
// back, or a required note for condition changes, so the phone never shows a tool as damaged
// without saying why. Escape cancels; the note stays in the box whenever saving fails.
import { trackDraft } from "../app/unsaved";
import { el } from "../lib/dom";
import { LIMITS } from "../lib/schema";
import type { Equipment } from "../lib/types";
import { noteProblem, type ActionSpec } from "./equipment-policy";

export interface ActionForm {
  element: HTMLElement;
  focus(): void;
  setBusy(busy: boolean): void;
  /** What is typed in the note box right now ("" for a plain confirm). */
  text(): string;
}

/** How close to the limit the counter starts showing, so it isn't noise on a short note. */
const COUNTER_FROM = 50;

export function createActionForm(
  spec: ActionSpec,
  item: Equipment,
  handlers: { submit(note: string): void; cancel(): void },
  /** Text to start with: a note carried over from a form that had to close. */
  startText = "",
): ActionForm {
  const fieldId = `action-note-${spec.id}`;
  // No maxlength: a long paste would be cut without a word. The counter and the message say how
  // much is too much, and nothing typed is thrown away.
  const note = spec.notePrompt
    ? trackDraft(el("textarea", { id: fieldId, dir: "auto", rows: "3", autocomplete: "off", "aria-describedby": `${fieldId}-help ${fieldId}-error` }))
    : null;
  if (note) note.value = startText;
  const counter = el("span", { class: "muted counter", "aria-live": "polite" });
  const problem = el("p", { class: "field-error", id: `${fieldId}-error` });
  const confirm = el("button", { type: "submit", class: spec.danger ? "danger" : "primary" }, spec.confirmLabel);
  const cancel = el("button", { type: "button" }, "Cancel");

  const showProblem = (text: string | null) => {
    problem.textContent = text ?? "";
    if (text) note?.setAttribute("aria-invalid", "true");
    else note?.removeAttribute("aria-invalid");
  };
  const updateCounter = () => {
    if (!note) return;
    const left = LIMITS.noteMessage - note.value.trim().length;
    // Only speak up near the limit, so screen readers aren't told on every key press.
    counter.textContent = left < 0 ? `${-left} too many` : left <= COUNTER_FROM ? `${left} left` : "";
  };
  note?.addEventListener("input", () => {
    updateCounter();
    // The message goes as soon as the note is fine again, not only on the next save.
    if (problem.textContent !== "" && noteProblem(note.value) === null) showProblem(null);
  });
  updateCounter();

  const form = el(
    "form",
    { class: "action-form", novalidate: "", "aria-label": spec.label },
    spec.notePrompt ? el("label", { for: fieldId }, spec.notePrompt) : el("p", {}, spec.confirmQuestion(item)),
    note,
    note ? problem : null,
    note ? el("p", { class: "muted field-help", id: `${fieldId}-help` }, spec.noteHelp, " ", counter) : null,
    el("div", { class: "actions" }, confirm, cancel),
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (note) {
      const wrong = noteProblem(note.value);
      showProblem(wrong);
      if (wrong) {
        note.focus();
        return;
      }
    }
    handlers.submit(note?.value.trim() ?? "");
  });
  cancel.addEventListener("click", () => handlers.cancel());
  form.addEventListener("keydown", (event) => {
    // Not while saving: the answer must still have a form to land in.
    if (event.key === "Escape" && !confirm.disabled) {
      event.preventDefault();
      handlers.cancel();
    }
  });

  return {
    element: form,
    focus: () => (note ?? confirm).focus(),
    setBusy(busy) {
      // The note is made read-only, not disabled, so it keeps its place for screen readers and its text stays selectable.
      if (note) note.readOnly = busy;
      confirm.disabled = busy;
      cancel.disabled = busy;
      confirm.textContent = busy ? "Saving" : spec.confirmLabel;
      form.setAttribute("aria-busy", String(busy));
    },
    text: () => note?.value ?? "",
  };
}
