// decide() and the watchers against a stand-in for the Firestore SDK: what is sent, and what is
// refused before sending. The rules side is "match /partOrders/{orderId}" in firebase/firestore.rules.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { person } from "../test/fixtures";
import type { PartOrder } from "./orders-model";

const calls = vi.hoisted(() => ({
  updates: [] as { ref: unknown; data: unknown }[],
  fail: null as unknown,
  listeners: [] as { target: unknown; next: (snap: unknown) => void }[],
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db: unknown, name: string) => ({ collection: name })),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join("/") })),
  query: vi.fn((base: unknown, ...parts: unknown[]) => ({ base, parts })),
  orderBy: vi.fn((field: string, dir: string) => `orderBy ${field} ${dir}`),
  limit: vi.fn((n: number) => `limit ${n}`),
  where: vi.fn((field: string, op: string, value: string) => `where ${field} ${op} ${value}`),
  serverTimestamp: vi.fn(() => "SERVER_TIME"),
  onSnapshot: vi.fn((target: unknown, next: (snap: unknown) => void) => {
    calls.listeners.push({ target, next });
    return vi.fn();
  }),
  updateDoc: vi.fn(async (ref: unknown, data: unknown) => {
    if (calls.fail) throw calls.fail;
    calls.updates.push({ ref, data });
  }),
}));

const { createOrdersRepo } = await import("./orders-repo");

const me = person({ uid: "u7", displayName: "Field Technician" });
const draft: PartOrder = {
  id: "order-c1", inspectionId: "c1", equipmentId: "eq", equipmentName: "Cordless drill", reason: "", items: [{ name: "Chuck key", qty: 1, note: "" }],
  state: "draft", draftedAt: null, note: "", decidedBy: "", decidedByName: "", decidedAt: null,
};
const snapDoc = (id: string, data: Record<string, unknown> | undefined) => ({ id, exists: () => data !== undefined, data: () => data });

describe("orders repo", () => {
  beforeEach(() => {
    calls.updates = [];
    calls.fail = null;
    calls.listeners = [];
  });

  it("records a decision with only the allowed fields and the server's time", async () => {
    await createOrdersRepo({} as never).decide(draft, { state: "approved", items: [{ name: " Chuck key ", qty: 3, note: "" }], note: " Usual shop " }, me);
    expect(calls.updates).toEqual([
      {
        ref: { path: "partOrders/order-c1" },
        data: { state: "approved", items: [{ name: "Chuck key", qty: 3, note: "" }], note: "Usual shop", decidedBy: "u7", decidedByName: "Field Technician", decidedAt: "SERVER_TIME" },
      },
    ]);
  });

  it("sends nothing for a list the rules would refuse, or an order already decided", async () => {
    const repo = createOrdersRepo({} as never);
    await expect(repo.decide(draft, { state: "approved", items: [], note: "" }, me)).rejects.toThrow("Add at least one part");
    await expect(repo.decide({ ...draft, state: "rejected", decidedByName: "Sam" }, { state: "approved", items: draft.items, note: "" }, me)).rejects.toThrow("Already decided by Sam.");
    expect(calls.updates).toEqual([]);
  });

  it("says an order is gone in words about orders", async () => {
    calls.fail = { code: "not-found" };
    await expect(createOrdersRepo({} as never).decide(draft, { state: "rejected", items: [], note: "" }, me)).rejects.toThrow("This order no longer exists.");
  });

  it("watches one check's order by its id, and says when there is none", () => {
    const seen: unknown[] = [];
    createOrdersRepo({} as never).watchOrderFor("c1", (o) => seen.push(o?.id ?? null), () => undefined);
    expect(calls.listeners[0]?.target).toEqual({ path: "partOrders/order-c1" });
    calls.listeners[0]?.next(snapDoc("order-c1", { inspectionId: "c1", state: "draft", items: [] }));
    calls.listeners[0]?.next(snapDoc("order-c1", undefined));
    expect(seen).toEqual(["order-c1", null]);
  });

  it("watches the newest 50 plus every draft, each order once", () => {
    const seen: string[][] = [];
    createOrdersRepo({} as never).watchOrders((list) => seen.push(list.map((o) => o.id)), () => undefined);
    expect(calls.listeners.map((l) => (l.target as { parts: unknown[] }).parts)).toEqual([["orderBy draftedAt desc", "limit 50"], ["where state == draft"]]);
    const data = (state: string) => ({ inspectionId: "c", state, items: [] });
    calls.listeners[0]?.next({ docs: [snapDoc("new", data("approved")), snapDoc("bad", { state: "draft" })] });
    calls.listeners[1]?.next({ docs: [snapDoc("old-draft", data("draft"))] });
    expect(seen).toEqual([["new"], ["new", "old-draft"]]);
  });
});
