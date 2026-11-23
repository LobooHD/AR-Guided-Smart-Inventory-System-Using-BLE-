// The small form that opens on a person's card to add, change or remove their phone number. It is
// built once per edit and moved (not rebuilt) when the board redraws, so typing, the caret and
// IME composition survive live updates. Removing a number asks first.
import { trackDraft } from "../app/unsaved";
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { personInSentence, possessive } from "../lib/format";
import { PHONE_EXAMPLE, PHONE_MAX, PHONE_PROBLEM, normalizePhone, type UserRow } from "./user-mapper";

export interface PhoneForm {
  uid: string;
  element: HTMLElement;
  input: HTMLInputElement;
  /** True while a save is on its way. */
  isSaving(): boolean;
}

export function createPhoneForm(
  user: UserRow,
  handlers: {
    save(phone: string): Promise<void>;
    /** The form is finished: `saved` says in words what happened, or null when nothing changed. */
    close(saved: string | null): void;
    /** A save failed after the form left the screen, so its own message can't be seen. */
    failed(problem: string): void;
  },
): PhoneForm {
  const fieldId = `phone-${user.uid}`;
  const input = trackDraft(
    el("input", { id: fieldId, type: "tel", inputmode: "tel", autocomplete: "off", maxlength: String(PHONE_MAX), placeholder: PHONE_EXAMPLE, "aria-describedby": `${fieldId}-help ${fieldId}-error` }),
    user.phone,
  );
  input.value = user.phone;
  const problem = el("p", { class: "field-error", id: `${fieldId}-error`, role: "alert" });
  // Focus keys, because the board redraws on live updates and puts focus back by key.
  const key = (name: string) => `phone-${name}-${user.uid}`;
  const save = el("button", { type: "submit", class: "primary", "data-focus-key": key("save") }, "Save");
  const cancel = el("button", { type: "button", "data-focus-key": key("cancel") }, "Cancel");
  const remove = el("button", { type: "button", class: "danger", "data-focus-key": key("remove") }, "Remove");
  const keep = el("button", { type: "button", "data-focus-key": key("keep") }, "Keep");
  const editRow = el("div", { class: "actions" }, save, cancel);
  const removeRow = el("div", { class: "phone-remove", hidden: "" }, el("p", {}, `Remove ${possessive(user.displayName)} phone number?`), el("div", { class: "actions" }, keep, remove));
  let busy = false;

  const showProblem = (text: string) => {
    problem.textContent = text;
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  const setBusy = (next: boolean) => {
    busy = next;
    input.readOnly = next;
    for (const button of [save, cancel, remove, keep]) button.disabled = next;
    save.textContent = next ? "Saving" : "Save";
  };
  const askRemove = (asking: boolean) => {
    removeRow.hidden = !asking;
    editRow.hidden = asking;
    input.readOnly = asking;
  };

  async function send(value: string): Promise<void> {
    setBusy(true);
    showProblem("");
    try {
      await handlers.save(value);
      handlers.close(`${possessive(user.displayName, true)} phone number was ${value === "" ? "removed" : "saved"}.`);
    } catch (e) {
      setBusy(false);
      askRemove(false);
      showProblem(friendlyError(e));
      if (form.isConnected) input.focus();
      else handlers.failed(`${possessive(user.displayName, true)} phone number wasn't saved. ${friendlyError(e)}`);
    }
  }

  input.addEventListener("input", () => {
    if (problem.textContent !== "" && normalizePhone(input.value) !== null) showProblem("");
  });
  cancel.addEventListener("click", () => handlers.close(null));
  keep.addEventListener("click", () => {
    input.value = user.phone;
    askRemove(false);
    input.focus();
  });
  remove.addEventListener("click", () => void send(""));

  const form = el(
    "form",
    { class: "phone-form", novalidate: "", "aria-label": `Phone number for ${personInSentence(user.displayName)}` },
    el("label", { for: fieldId }, "Phone number"),
    input,
    problem,
    el("p", { class: "muted field-help", id: `${fieldId}-help` }, "To remove the number, clear the box and save."),
    editRow,
    removeRow,
  );
  form.addEventListener("keydown", (event) => {
    // Not while saving: the answer must still have a form to land in.
    if (event.key !== "Escape" || busy) return;
    event.preventDefault();
    handlers.close(null);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !removeRow.hidden) return;
    const value = normalizePhone(input.value);
    if (value === null) {
      showProblem(PHONE_PROBLEM);
      input.focus();
      return;
    }
    showProblem("");
    if (value === user.phone) {
      handlers.close(null);
    } else if (value === "") {
      // Emptying the box deletes something that was there, so it asks first.
      askRemove(true);
      keep.focus();
    } else {
      void send(value);
    }
  });

  return { uid: user.uid, element: form, input, isSaving: () => busy };
}
