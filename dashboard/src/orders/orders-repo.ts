// The dashboard's side of part orders: read the drafts the assistant wrote, and record a
// technician's decision. Drafts are written only by the assistant's account on the PC; nobody
// deletes an order. The rules ("match /partOrders/{orderId}") allow one decision per order.
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where, type Firestore } from "firebase/firestore";
import { UserFacingError, errorCode } from "../lib/errors";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { buildDecision, mergeOrders, orderIdFor, toOrder, type Decision, type PartOrder } from "./orders-model";

/** Kept here rather than in lib/schema.ts until that file is free to change. */
export const PART_ORDERS = "partOrders";

/** The most recent orders the full list reads. */
export const ORDERS_SHOWN = 50;

export interface OrdersRepo {
  watchOrders(onChange: (orders: PartOrder[]) => void, onError: (error: unknown) => void): Unsubscribe;
  /** The order drafted for one check, or null while there is none. */
  watchOrderFor(inspectionId: string, onChange: (order: PartOrder | null) => void, onError: (error: unknown) => void): Unsubscribe;
  decide(order: PartOrder, decision: Decision, me: UserProfile): Promise<void>;
}

type Snap = { id: string; data: (o: { serverTimestamps: "estimate" }) => Record<string, unknown> | undefined };
const read = (s: Snap): PartOrder | null => {
  const data = s.data({ serverTimestamps: "estimate" });
  return data ? toOrder(s.id, data) : null;
};

export function createOrdersRepo(db: Firestore): OrdersRepo {
  return {
    watchOrders(onChange, onError) {
      // The newest orders, plus every draft however old, so one waiting for a decision never drops
      // off the list when 50 newer ones arrive (the same fix as the checks list).
      const all = collection(db, PART_ORDERS);
      let newest: PartOrder[] = [];
      let drafts: PartOrder[] = [];
      const many = (docs: Snap[]) => docs.map(read).filter((o): o is PartOrder => o !== null);
      const emit = () => onChange(mergeOrders(newest, drafts));
      const stopNewest = onSnapshot(query(all, orderBy("draftedAt", "desc"), limit(ORDERS_SHOWN)), (snap) => { newest = many(snap.docs); emit(); }, onError);
      const stopDrafts = onSnapshot(query(all, where("state", "==", "draft")), (snap) => { drafts = many(snap.docs); emit(); }, onError);
      return () => {
        stopNewest();
        stopDrafts();
      };
    },
    watchOrderFor(inspectionId, onChange, onError) {
      return onSnapshot(doc(db, PART_ORDERS, orderIdFor(inspectionId)), (snap) => onChange(snap.exists() ? read(snap) : null), onError);
    },
    async decide(order, decision, me) {
      if (order.state !== "draft") throw new UserFacingError(`Already decided by ${order.decidedByName || "another technician"}.`);
      const built = buildDecision(decision, me);
      if (!built.ok) throw new UserFacingError(built.problem);
      try {
        await updateDoc(doc(db, PART_ORDERS, order.id), { ...built.payload, decidedAt: serverTimestamp() });
      } catch (error) {
        // friendlyError's wording for "not-found" is about tools.
        if (errorCode(error) === "not-found") throw new UserFacingError("This order no longer exists.");
        throw error;
      }
    },
  };
}
