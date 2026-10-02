// Which actions a person sees on a tool. Mirrors firestore.rules (and EquipmentPolicy in the phone
// app) so the dashboard never offers a button the server will refuse. The rules are still the real
// gate; this only decides what to show. To add an action, add it here and handle its id in the panel.
import type { Equipment, UserProfile } from "../lib/types";

export type ActionId = "forceReturn" | "markDamaged" | "markGood" | "addNote";

export interface ActionSpec {
  id: ActionId;
  label: string;
  /** Styled as destructive. */
  danger: boolean;
  /** Text the person must write before it goes through (shown above the box), or null for a plain confirm. */
  notePrompt: string | null;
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
    confirmQuestion: (item) =>
      `Take ${item.name} back from ${item.holderName ?? "its holder"}? It goes back to storage and the return is logged under your name.`,
    confirmLabel: "Take back",
  },
  markDamaged: {
    id: "markDamaged",
    label: "Mark damaged",
    danger: true,
    notePrompt: "What's wrong with it? Workers see this note on the phone.",
    confirmQuestion: () => "",
    confirmLabel: "Mark damaged",
  },
  markGood: {
    id: "markGood",
    label: "Mark good",
    danger: false,
    notePrompt: "What was fixed or checked? Workers see this note on the phone.",
    confirmQuestion: () => "",
    confirmLabel: "Mark good",
  },
  addNote: {
    id: "addNote",
    label: "Add note",
    danger: false,
    notePrompt: "Note about the tool's condition (it stays as it is):",
    confirmQuestion: () => "",
    confirmLabel: "Save note",
  },
};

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
