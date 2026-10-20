// The small form that opens under an action button: a plain "are you sure?" for taking a tool
// back, or a required note for condition changes, so the phone never shows "Damaged" without
// saying why. Escape cancels; the note is kept if saving fails, so nothing typed is lost.
import { el } from "../lib/dom";
import { LIMITS } from "../lib/schema";
import type { Equipment } from "../lib/types";
import type { ActionSpec } from "./equipment-policy";

export interface ActionForm {
  element: HTMLElement;
  focus(): void;
  setBusy(busy: boolean): void;
}

export function createActionForm(
  spec: ActionSpec,
  item: Equipment,
  handlers: { submit(note: string): void; cancel(): void },
): ActionForm {
  const fieldId = `action-note-${spec.id}`;
  const note = spec.notePrompt
    ? el("textarea", { id: fieldId, dir: "auto", rows: "3", maxlength: String(LIMITS.noteMessage), required: "", autocomplete: "off" })
    : null;
  const counter = el("span", { class: "muted counter", "aria-live": "polite" });
  const confirm = el("button", { type: "submit", class: spec.danger ? "danger" : "primary" }, spec.confirmLabel);
  const cancel = el("button", { type: "button" }, "Cancel");

  const updateCounter = () => {
    if (!note) return;
    const left = LIMITS.noteMessage - note.value.length;
    // Only speak up near the limit, so screen readers aren't told on every key press.
    counter.textContent = left <= 50 ? `${left} characters left` : "";
  };
  note?.addEventListener("input", updateCounter);

  const form = el(
    "form",
    { class: "action-form", "aria-label": spec.label },
    spec.notePrompt ? el("label", { for: fieldId }, spec.notePrompt) : el("p", {}, spec.confirmQuestion(item)),
    note,
    note ? counter : null,
    el("div", { class: "actions" }, confirm, cancel),
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    handlers.submit(note?.value ?? "");
  });
  cancel.addEventListener("click", () => handlers.cancel());
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      handlers.cancel();
    }
  });

  return {
    element: form,
    focus: () => (note ?? confirm).focus(),
    setBusy(busy) {
      for (const control of [note, confirm, cancel]) if (control) control.disabled = busy;
      confirm.textContent = busy ? "Saving..." : spec.confirmLabel;
      form.setAttribute("aria-busy", String(busy));
    },
  };
}
