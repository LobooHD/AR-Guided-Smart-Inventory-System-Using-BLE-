// Maintenance checks as the dashboard sees them (the HoD's workflow, ADR 0010): a person's photo
// of a tool, the assistant's label, and the technician's note. Pure (no Firebase imports) and
// checked field by field, like the other mappers, so it is unit tested.
import { toDate } from "../equipment/equipment-mapper";

type Data = Record<string, unknown>;

/** The same limits as firebase/firestore.rules. */
export const CHECK_LIMITS = { photoBytes: 700 * 1024, note: 500, instructions: 1000 } as const;

/** good: nothing differs from the reference. attention: a technician should look. unsure: the assistant could not compare. */
export type Verdict = "good" | "attention" | "unsure";
export type CheckState = "pending" | "checked" | "reviewed";

export interface Check {
  id: string;
  equipmentId: string;
  photo: Uint8Array | null;
  requestedByName: string;
  createdAt: Date | null;
  state: CheckState;
  /** null until the assistant has labelled it. */
  verdict: Verdict | null;
  aiSaw: string;
  checkedAt: Date | null;
  note: string;
  reviewedByName: string;
  reviewedAt: Date | null;
}

export interface Reference {
  equipmentId: string;
  photo: Uint8Array | null;
  instructions: string;
  updatedByName: string;
  updatedAt: Date | null;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Firestore hands bytes over as an object with toUint8Array(). */
export function bytesOf(v: unknown): Uint8Array | null {
  if (v instanceof Uint8Array) return v.length > 0 ? v : null;
  const maybe = v as { toUint8Array?: unknown } | null;
  if (maybe && typeof maybe.toUint8Array === "function") {
    const bytes = (maybe.toUint8Array as () => unknown)();
    return bytes instanceof Uint8Array && bytes.length > 0 ? bytes : null;
  }
  return null;
}

/** null for a document that is not a usable check. */
export function toCheck(id: string, d: Data): Check | null {
  const state = d.state === "pending" || d.state === "checked" || d.state === "reviewed" ? d.state : null;
  if (!state || typeof d.equipmentId !== "string" || d.equipmentId === "") return null;
  const verdict = d.verdict === "good" || d.verdict === "attention" || d.verdict === "unsure" ? d.verdict : null;
  return {
    id,
    equipmentId: d.equipmentId,
    photo: bytesOf(d.photo),
    requestedByName: str(d.requestedByName),
    createdAt: toDate(d.createdAt),
    state,
    verdict: state === "pending" ? null : verdict,
    aiSaw: str(d.aiSaw),
    checkedAt: toDate(d.checkedAt),
    note: str(d.note),
    reviewedByName: str(d.reviewedByName),
    reviewedAt: toDate(d.reviewedAt),
  };
}

export function toReference(equipmentId: string, d: Data): Reference {
  return { equipmentId, photo: bytesOf(d.photo), instructions: str(d.instructions), updatedByName: str(d.updatedByName), updatedAt: toDate(d.updatedAt) };
}

/** A check a technician still has to look at: labelled "attention" or "unsure", with no note yet. */
export function needsReview(c: Check): boolean {
  return c.state === "checked" && c.verdict !== "good";
}

/** Newest first; one still being sent (no server time yet) goes first. */
export function newestFirst(checks: readonly Check[]): Check[] {
  const time = (c: Check) => c.createdAt?.getTime() ?? Infinity;
  return [...checks].sort((a, b) => time(b) - time(a) || a.id.localeCompare(b.id));
}

export function labelOf(c: Check): { text: string; tone: "green" | "amber" | "red" | "gray" } {
  if (c.state === "pending" || c.verdict === null) return { text: "Waiting", tone: "gray" };
  if (c.verdict === "good") return { text: "Looks good", tone: "green" };
  if (c.verdict === "attention") return { text: "Needs a look", tone: "red" };
  return { text: "Not sure", tone: "amber" };
}

/** The assistant's finding in one line, or "" while it hasn't looked yet. */
export function findingOf(c: Check): string {
  if (c.state === "pending" || c.verdict === null) return "";
  if (c.verdict === "good") return "Matches the reference photo.";
  const saw = c.aiSaw.replace(/\s+/g, " ").trim();
  return saw || (c.verdict === "unsure" ? "Couldn't compare with the reference photo." : "Looks different from the reference photo.");
}

/** Checks that need review now and were not in the last list seen: the ones to alert about. */
export function newlyNeedingReview(before: ReadonlySet<string>, checks: readonly Check[]): Check[] {
  return checks.filter((c) => needsReview(c) && !before.has(c.id));
}

export function noteProblem(text: string): string | null {
  if (text.trim() === "") return "Write a note first.";
  if (text.length > CHECK_LIMITS.note) return `Keep the note under ${CHECK_LIMITS.note} characters.`;
  return null;
}

export function instructionsProblem(text: string): string | null {
  if (text.length > CHECK_LIMITS.instructions) return `Keep the instructions under ${CHECK_LIMITS.instructions} characters.`;
  return null;
}

/** The size to draw a photo at so its longer side is at most `max` pixels. Never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
