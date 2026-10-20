// What each maintenance entry means, worked out from data that is already stored, so no new field
// and no rules change is needed and the phone app's notes read the same way.
//
// Every note records the tool's condition as it was once the note landed (firestore.rules insist on
// it), and a condition change is always saved together with its note (dashboard and phone both do
// this in one transaction). So, reading the notes oldest to newest:
//   - a note whose condition differs from the note before it is the one that changed it:
//     to "damaged" = a damage report, to "good" = a repair sign-off;
//   - a note that keeps the condition is a general note and changed nothing.
// Tools start out good, so the very first note is a damage report only if it says "damaged".
import type { ConditionNote, TrackingLog } from "../lib/types";

export type NoteKind = "note" | "damage" | "repair";

export const NOTE_KIND_LABELS: Record<NoteKind, string> = {
  note: "General note",
  damage: "Damage report",
  repair: "Repaired",
};

/**
 * @param notesNewestFirst notes as the query returns them
 * @param complete true when this is every note the tool has (the page wasn't cut off), so the
 *   oldest one can be judged against the tool's starting condition
 */
export function classifyNotes(notesNewestFirst: readonly ConditionNote[], complete: boolean): NoteKind[] {
  return notesNewestFirst.map((note, i) => {
    const older = notesNewestFirst[i + 1];
    if (older) return older.condition === note.condition ? "note" : note.condition === "damaged" ? "damage" : "repair";
    if (complete) return note.condition === "damaged" ? "damage" : "note";
    // The note before this one wasn't loaded, so whether it changed anything can't be told.
    return "note";
  });
}

/** The report that put a damaged tool into maintenance: the newest damage report in the notes, or null if it isn't among them. */
export function latestDamageReport(notesNewestFirst: readonly ConditionNote[], complete: boolean): ConditionNote | null {
  const kinds = classifyNotes(notesNewestFirst, complete);
  const index = kinds.indexOf("damage");
  return index >= 0 ? notesNewestFirst[index] ?? null : null;
}

/**
 * When the current borrowing started: the newest "issue" log for this tool by the person who has it
 * now. The rules only allow issuing to yourself, and a tool can't be issued twice without a return
 * in between, so that log is the start of the open session. Null when it isn't among the logs given.
 */
export function sessionStart(logsNewestFirst: readonly TrackingLog[], holderUid: string): Date | null {
  for (const log of logsNewestFirst) {
    if (log.action === "return") return null;
    if (log.action === "issue") return log.userUid === holderUid ? log.at : null;
  }
  return null;
}
