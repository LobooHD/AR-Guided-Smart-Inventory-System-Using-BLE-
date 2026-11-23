// A small "are you sure?" in the middle of the screen, for the few moments where one click would
// throw work away. Built on <dialog>, so the browser keeps focus inside it and Escape means "no".
import { el } from "../lib/dom";

export interface ConfirmOptions {
  title: string;
  text: string;
  confirmLabel: string;
  /** The safe choice; it is focused first, so Enter never throws anything away by accident. */
  cancelLabel: string;
}

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  const confirm = el("button", { type: "button", class: "danger" }, options.confirmLabel);
  const cancel = el("button", { type: "button", class: "primary" }, options.cancelLabel);
  const dialog = el(
    "dialog",
    { class: "confirm-dialog", "aria-labelledby": "confirm-title", "aria-describedby": "confirm-text" },
    el("h2", { id: "confirm-title" }, options.title),
    el("p", { id: "confirm-text", class: "muted" }, options.text),
    el("div", { class: "actions" }, cancel, confirm),
  );
  document.body.append(dialog);

  return new Promise((resolve) => {
    const answer = (yes: boolean) => {
      dialog.close();
      dialog.remove();
      resolve(yes);
    };
    confirm.addEventListener("click", () => answer(true));
    cancel.addEventListener("click", () => answer(false));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      answer(false);
    });
    dialog.showModal();
    cancel.focus();
  });
}
