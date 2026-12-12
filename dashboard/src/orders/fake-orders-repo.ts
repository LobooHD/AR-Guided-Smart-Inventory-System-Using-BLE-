// A stand-in for the orders repo, for tests: it keeps orders in memory, pushes them to watchers
// like onSnapshot does, and records every decision. Only tests import this.
import type { UserProfile } from "../lib/types";
import type { Decision, PartOrder } from "./orders-model";
import type { OrdersRepo } from "./orders-repo";

export interface FakeOrdersRepo extends OrdersRepo {
  decisions: { order: PartOrder; decision: Decision; me: UserProfile }[];
  /** Adds or replaces an order and tells every watcher, as a snapshot would. */
  put(order: PartOrder): void;
  /** Makes watchers fail, as a listener error would. */
  fail(error: unknown): void;
  /** Settles the decide() calls still open: the next one resolves, or rejects with the error given. */
  settle(error?: unknown): void;
  watchers(): number;
}

export function createFakeOrdersRepo(initial: PartOrder[] = []): FakeOrdersRepo {
  const orders = new Map(initial.map((o) => [o.id, o]));
  const all = new Set<{ next: (o: PartOrder[]) => void; error: (e: unknown) => void }>();
  const single = new Set<{ inspectionId: string; next: (o: PartOrder | null) => void; error: (e: unknown) => void }>();
  const open: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  const decisions: FakeOrdersRepo["decisions"] = [];

  const forCheck = (inspectionId: string) => [...orders.values()].find((o) => o.inspectionId === inspectionId) ?? null;

  return {
    decisions,
    watchOrders(onChange, onError) {
      const w = { next: onChange, error: onError };
      all.add(w);
      onChange([...orders.values()]);
      return () => all.delete(w);
    },
    watchOrderFor(inspectionId, onChange, onError) {
      const w = { inspectionId, next: onChange, error: onError };
      single.add(w);
      onChange(forCheck(inspectionId));
      return () => single.delete(w);
    },
    decide(order, decision, me) {
      decisions.push({ order, decision, me });
      return new Promise<void>((resolve, reject) => open.push({ resolve, reject }));
    },
    put(order) {
      orders.set(order.id, order);
      for (const w of all) w.next([...orders.values()]);
      for (const w of single) if (w.inspectionId === order.inspectionId) w.next(order);
    },
    fail(error) {
      for (const w of [...all, ...single]) w.error(error);
    },
    settle(error) {
      const next = open.shift();
      if (error === undefined) next?.resolve();
      else next?.reject(error);
    },
    watchers: () => all.size + single.size,
  };
}
