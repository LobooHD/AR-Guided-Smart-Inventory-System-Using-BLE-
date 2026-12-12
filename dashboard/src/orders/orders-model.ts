// Part orders as the dashboard sees them: after a check that needs a look, the assistant drafts the
// parts a fix would need, and a technician edits the list and approves or rejects it, once.
// Pure (no Firebase imports) so the mapping, the checks on an edited list and the exact update
// sent to Firestore are unit tested. The limits mirror "match /partOrders/{orderId}" in
// firebase/firestore.rules; a change there needs the same change here.
import { toDate } from "../equipment/equipment-mapper";
import type { UserProfile } from "../lib/types";

type Data = Record<string, unknown>;

export const ORDER_LIMITS = { items: 6, name: 80, note: 120, qtyMin: 1, qtyMax: 20, reason: 500, decisionNote: 500 } as const;

export type OrderState = "draft" | "approved" | "rejected";
export type DecisionState = Exclude<OrderState, "draft">;

export interface OrderItem {
  name: string;
  qty: number;
  note: string;
}

export interface PartOrder {
  id: string;
  inspectionId: string;
  equipmentId: string;
  equipmentName: string;
  /** What the check saw, in the assistant's words. */
  reason: string;
  items: OrderItem[];
  state: OrderState;
  draftedAt: Date | null;
  /** The technician's note; "" when there is none. */
  note: string;
  decidedBy: string;
  decidedByName: string;
  decidedAt: Date | null;
}

/** What a technician decided, as typed: names and notes untrimmed, quantities possibly out of range. */
export interface Decision {
  state: DecisionState;
  items: readonly OrderItem[];
  note: string;
}

/** The fields the rules let a technician change, without decidedAt (the repo adds the server time). */
export interface DecisionPayload {
  state: DecisionState;
  items: OrderItem[];
  note?: string;
  decidedBy: string;
  decidedByName: string;
}

/** A problem with an edited list; row is the index of the part it is about, if any. */
export interface ItemsProblem {
  ok: false;
  problem: string;
  row: number | null;
}

/** The assistant writes one order per check, so the order's id follows from the check's. */
export const orderIdFor = (inspectionId: string): string => `order-${inspectionId}`;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Whole numbers from 1 to 20; anything that is not a number counts as 1. */
export function clampQty(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return ORDER_LIMITS.qtyMin;
  return Math.min(ORDER_LIMITS.qtyMax, Math.max(ORDER_LIMITS.qtyMin, Math.round(value)));
}

function toItem(raw: unknown): OrderItem | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Data;
  const name = oneLine(str(r.name));
  if (!name) return null;
  return { name, qty: clampQty(r.qty), note: oneLine(str(r.note)) };
}

/** null for a document that is not a usable order. Parts without a name are left out. */
export function toOrder(id: string, d: Data): PartOrder | null {
  const state = d.state === "draft" || d.state === "approved" || d.state === "rejected" ? d.state : null;
  if (!state || typeof d.inspectionId !== "string" || d.inspectionId === "" || !Array.isArray(d.items)) return null;
  const decided = state !== "draft";
  return {
    id,
    inspectionId: d.inspectionId,
    equipmentId: str(d.equipmentId),
    equipmentName: str(d.equipmentName),
    reason: str(d.reason),
    items: d.items.map(toItem).filter((i): i is OrderItem => i !== null),
    state,
    draftedAt: toDate(d.draftedAt),
    note: decided ? str(d.note) : "",
    decidedBy: decided ? str(d.decidedBy) : "",
    decidedByName: decided ? str(d.decidedByName) : "",
    decidedAt: decided ? toDate(d.decidedAt) : null,
  };
}

/**
 * Tidies an edited list for saving: trims, makes quantities whole numbers from 1 to 20 and drops
 * rows left completely empty. Approving needs at least one part; rejecting may clear the list.
 */
export function cleanItems(items: readonly OrderItem[], state: DecisionState): { ok: true; items: OrderItem[] } | ItemsProblem {
  const cleaned: OrderItem[] = [];
  const seen = new Map<string, number>();
  for (const [row, raw] of items.entries()) {
    const name = oneLine(raw.name);
    const note = oneLine(raw.note);
    if (!name && !note) continue;
    if (!name) return { ok: false, problem: "Give every part a name.", row };
    if (name.length > ORDER_LIMITS.name) return { ok: false, problem: `Keep part names under ${ORDER_LIMITS.name} characters.`, row };
    if (note.length > ORDER_LIMITS.note) return { ok: false, problem: `Keep each part's note under ${ORDER_LIMITS.note} characters.`, row };
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) return { ok: false, problem: `“${name}” is on the list twice.`, row };
    seen.set(key, row);
    cleaned.push({ name, qty: clampQty(raw.qty), note });
  }
  if (cleaned.length > ORDER_LIMITS.items) return { ok: false, problem: `An order can have at most ${ORDER_LIMITS.items} parts.`, row: null };
  if (state === "approved" && cleaned.length === 0) return { ok: false, problem: "Add at least one part to approve, or reject the order.", row: null };
  return { ok: true, items: cleaned };
}

/** The exact update for a decision, or what is wrong with it. */
export function buildDecision(decision: Decision, me: Pick<UserProfile, "uid" | "displayName">): { ok: true; payload: DecisionPayload } | ItemsProblem {
  const items = cleanItems(decision.items, decision.state);
  if (!items.ok) return items;
  const note = decision.note.trim();
  if (note.length > ORDER_LIMITS.decisionNote) return { ok: false, problem: `Keep the note under ${ORDER_LIMITS.decisionNote} characters.`, row: null };
  return {
    ok: true,
    payload: { state: decision.state, items: items.items, ...(note ? { note } : {}), decidedBy: me.uid, decidedByName: me.displayName },
  };
}

/** Two lists of orders as one, each order once (the later list wins: it is the fresher copy). */
export function mergeOrders(...lists: (readonly PartOrder[])[]): PartOrder[] {
  const byId = new Map<string, PartOrder>();
  for (const list of lists) for (const o of list) byId.set(o.id, o);
  return [...byId.values()];
}

// A draft with no time yet (null) was just written: on top. Snapshots are read with estimated
// server times, so a decided order lacking decidedAt is bad data and sorts by when it was drafted.
const time = (d: Date | null): number => d?.getTime() ?? Infinity;

/** Drafts first, newest first; then decided orders, most recently decided first. */
export function groupOrders(orders: readonly PartOrder[]): { drafts: PartOrder[]; decided: PartOrder[] } {
  const drafts = orders.filter((o) => o.state === "draft").sort((a, b) => time(b.draftedAt) - time(a.draftedAt) || a.id.localeCompare(b.id));
  const decided = orders
    .filter((o) => o.state !== "draft")
    .sort((a, b) => time(b.decidedAt ?? b.draftedAt) - time(a.decidedAt ?? a.draftedAt) || a.id.localeCompare(b.id));
  return { drafts, decided };
}

export function sortOrders(orders: readonly PartOrder[]): PartOrder[] {
  const { drafts, decided } = groupOrders(orders);
  return [...drafts, ...decided];
}

export function stateLabel(order: PartOrder): string {
  const who = order.decidedByName || "a technician";
  if (order.state === "approved") return `Approved by ${who}`;
  if (order.state === "rejected") return `Rejected by ${who}`;
  return "Draft";
}
