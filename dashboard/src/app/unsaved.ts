// Finds text someone typed and hasn't saved, so leaving the page, opening another tool, signing out
// or closing the tab can ask first. A form marks its field with data-draft holding the value it
// started with.
import { askConfirm } from "./confirm-dialog";

type DraftField = HTMLInputElement | HTMLTextAreaElement;

/** Marks a field as one whose typing matters. `saved` is what is already stored ("" for a new note). */
export function trackDraft<T extends DraftField>(field: T, saved = ""): T {
  field.dataset.draft = saved.trim();
  return field;
}

export function hasUnsavedText(root: ParentNode): boolean {
  return [...root.querySelectorAll<DraftField>("[data-draft]")].some((field) => field.value.trim() !== field.dataset.draft);
}

// The question on screen, if any: a second way out pressed meanwhile gets the same answer, not a second dialog.
let asking: Promise<boolean> | null = null;

/**
 * Asks before something typed under `root` is thrown away. True when nothing would be lost or the
 * person chose to go; false when they stayed to keep writing.
 */
export function confirmLosingText(root: ParentNode, title: string, confirmLabel: string): Promise<boolean> {
  if (!hasUnsavedText(root)) return Promise.resolve(true);
  asking ??= askConfirm({ title, text: "What you were writing hasn't been saved and will be lost.", confirmLabel, cancelLabel: "Keep writing" }).finally(() => (asking = null));
  return asking;
}
