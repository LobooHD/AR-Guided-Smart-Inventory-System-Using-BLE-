// Which actions a person sees on a tool. Mirrors firestore.rules (and EquipmentPolicy in the phone
// app) so the dashboard never offers a button the server will refuse. The rules are still the real
// gate; this only decides what to show. To add an action, add it here and handle its id in the panel.
import { SOMEONE, inSentence } from "../lib/format";
import { LIMITS } from "../lib/schema";
import type { Equipment, UserProfile } from "../lib/types";

export type ActionId = "forceReturn" | "markDamaged" | "markGood" | "addNote";

export interface ActionSpec {
  id: ActionId;
  label: string;
  /** Styled as destructive. Only taking a tool back is: it changes who is answerable for it. */
  danger: boolean;
  /** The question over the note box (the note is required), or null for a plain confirm. */
  notePrompt: string | null;
  /** What saving will do, in one line under the box. */
  noteHelp: string;
  /** The question asked before a plain confirm. */
  confirmQuestion: (item: Equipment) => string;
  /** Label of the button that finally does it. */
  confirmLabel: string;
}

const ACTIONS: Record<ActionId, ActionSpec> = {
  forceReturn: {
    id: "forceReturn",
    label: "Take back",
    danger: true,
    notePrompt: null,
    noteHelp: "",
    confirmQuestion: (item) =>
      `Take ${item.name} back from ${inSentence(item.holderName ?? SOMEONE)}? It will go back to storage, and the return will be saved under your name.`,
    confirmLabel: "Take back",
  },
  markDamaged: {
    id: "markDamaged",
    label: "Report damage",
    danger: false,
    notePrompt: "What's wrong with it?",
    noteHelp: "It will be marked as needing repair, and nobody can borrow it until it's repaired. Workers see your note on their phone.",
    confirmQuestion: () => "",
    confirmLabel: "Report damage",
  },
  markGood: {
    id: "markGood",
    label: "Mark repaired",
    danger: false,
    notePrompt: "What was fixed?",
    noteHelp: "It will be marked as working again, so it can be borrowed.",
    confirmQuestion: () => "",
    confirmLabel: "Mark repaired",
  },
  addNote: {
    id: "addNote",
    label: "Add note",
    danger: false,
    notePrompt: "Your note",
    noteHelp: "This won't change the tool's condition.",
    confirmQuestion: () => "",
    confirmLabel: "Save note",
  },
};

/**
 * What is wrong with a note as typed, or null when it can be saved. The limit is the rules' own
 * (LIMITS.noteMessage); checking here puts the answer next to the box instead of a refusal later.
 */
export function noteProblem(typed: string): string | null {
  const length = typed.trim().length;
  if (length === 0) return "Write a short note first.";
  const over = length - LIMITS.noteMessage;
  return over > 0 ? `Notes can be up to ${LIMITS.noteMessage} characters. Yours is ${over} over.` : null;
}

const isStaff = (me: UserProfile) => me.role === "admin" || me.role === "technician";

export function availableActions(item: Equipment, me: UserProfile): ActionSpec[] {
  if (!me.active) return [];
  const actions: ActionSpec[] = [];
  if (me.role === "admin" && item.status === "issued") actions.push(ACTIONS.forceReturn);
  if (isStaff(me)) {
    actions.push(item.condition === "good" ? ACTIONS.markDamaged : ACTIONS.markGood);
    actions.push(ACTIONS.addNote);
  }
  return actions;
}

/** Whether an action someone started is still possible after the tool changed under them. */
export const isStillAvailable = (id: ActionId, item: Equipment, me: UserProfile): boolean =>
  availableActions(item, me).some((a) => a.id === id);
