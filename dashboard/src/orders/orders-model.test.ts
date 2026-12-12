import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures";
import { ORDER_LIMITS, buildDecision, clampQty, cleanItems, groupOrders, mergeOrders, orderIdFor, sortOrders, stateLabel, toOrder, type OrderItem, type PartOrder } from "./orders-model";

const at = (ms: number) => new Date(ms);
const stamp = (ms: number) => ({ toDate: () => at(ms) });
const item = (name: string, qty = 1, note = ""): OrderItem => ({ name, qty, note });
const draftData = (over: Record<string, unknown> = {}) => ({
  inspectionId: "c1", equipmentId: "eq-drill", equipmentName: "Cordless drill", reason: "The chuck key is missing.",
  items: [{ name: "Drill chuck key", qty: 1, note: "13 mm" }], state: "draft", draftedAt: stamp(5), ...over,
});
const order = (id: string, over: Partial<PartOrder> = {}): PartOrder => ({
  id, inspectionId: id, equipmentId: "eq", equipmentName: "Tool", reason: "", items: [item("Part")], state: "draft", draftedAt: null,
  note: "", decidedBy: "", decidedByName: "", decidedAt: null, ...over,
});

describe("toOrder", () => {
  it("reads a draft", () => {
    expect(toOrder("order-c1", draftData())).toEqual({
      id: "order-c1", inspectionId: "c1", equipmentId: "eq-drill", equipmentName: "Cordless drill", reason: "The chuck key is missing.",
      items: [{ name: "Drill chuck key", qty: 1, note: "13 mm" }], state: "draft", draftedAt: at(5),
      note: "", decidedBy: "", decidedByName: "", decidedAt: null,
    });
  });
  it("reads a decision, and ignores decision fields on a draft", () => {
    const decided = { state: "approved", note: "Order two.", decidedBy: "u1", decidedByName: "Field Technician", decidedAt: stamp(9) };
    expect(toOrder("o", draftData(decided))).toMatchObject({ state: "approved", note: "Order two.", decidedBy: "u1", decidedByName: "Field Technician", decidedAt: at(9) });
    expect(toOrder("o", draftData({ ...decided, state: "draft" }))).toMatchObject({ note: "", decidedByName: "", decidedAt: null });
  });
  it("refuses a document without a usable state, check or list of parts", () => {
    expect(toOrder("o", draftData({ state: "sent" }))).toBeNull();
    expect(toOrder("o", draftData({ state: undefined }))).toBeNull();
    expect(toOrder("o", draftData({ inspectionId: undefined }))).toBeNull();
    expect(toOrder("o", draftData({ inspectionId: 42 }))).toBeNull();
    expect(toOrder("o", draftData({ inspectionId: "" }))).toBeNull();
    expect(toOrder("o", draftData({ items: undefined }))).toBeNull();
    expect(toOrder("o", draftData({ items: "Drill chuck key" }))).toBeNull();
    expect(toOrder("o", {})).toBeNull();
  });
  it("tolerates missing and wrongly typed fields", () => {
    const o = toOrder("o", { inspectionId: "c1", state: "rejected", items: [], equipmentName: 7, reason: null, draftedAt: "yesterday", decidedByName: ["x"] });
    expect(o).toMatchObject({ equipmentId: "", equipmentName: "", reason: "", items: [], draftedAt: null, decidedByName: "", decidedAt: null });
  });
  it("keeps parts with a name, tidied, and leaves out the rest", () => {
    const items = [{ name: "  Battery   pack ", qty: 2.5, note: 3 }, { name: "" }, { qty: 2 }, "Brush", null, [1], { name: "Brush", qty: "2" }, { name: "Blade", qty: 0 }, { name: "Bit", qty: 21 }];
    expect(toOrder("o", draftData({ items }))?.items).toEqual([item("Battery pack", 3), item("Brush", 1), item("Blade", 1), item("Bit", 20)]);
  });
  it("names the order after its check", () => {
    expect(orderIdFor("abc")).toBe("order-abc");
  });
});

describe("clampQty", () => {
  it("whole numbers from 1 to 20", () => {
    expect([0, 1, 2.5, 2.4, 20, 21, -3, Number.NaN, Infinity, "4", null].map(clampQty)).toEqual([1, 1, 3, 2, 20, 20, 1, 1, 1, 1, 1]);
  });
});

describe("cleanItems", () => {
  it("trims, clamps quantities and drops rows left empty", () => {
    expect(cleanItems([item("  Chuck   key ", 0, " 13  mm "), item("  ", 3, ""), item("Battery", 21), item("Brush", 2.5)], "approved")).toEqual({
      ok: true, items: [item("Chuck key", 1, "13 mm"), item("Battery", 20), item("Brush", 3)],
    });
  });
  it("needs at least one part to approve, none to reject", () => {
    expect(cleanItems([], "approved")).toEqual({ ok: false, problem: "Add at least one part to approve, or reject the order.", row: null });
    expect(cleanItems([item(" ")], "approved")).toMatchObject({ ok: false, row: null });
    expect(cleanItems([], "rejected")).toEqual({ ok: true, items: [] });
  });
  it("allows 6 parts and refuses 7", () => {
    const six = ["A", "B", "C", "D", "E", "F"].map((n) => item(n));
    expect(cleanItems(six, "approved").ok).toBe(true);
    expect(cleanItems([...six, item("G")], "approved")).toEqual({ ok: false, problem: "An order can have at most 6 parts.", row: null });
    expect(cleanItems([...six, item("G")], "rejected").ok).toBe(false);
  });
  it("refuses the same part twice, whatever the case or spacing, and points at the second", () => {
    expect(cleanItems([item("Chuck key"), item("Brush"), item(" chuck  KEY ")], "approved")).toEqual({ ok: false, problem: "“chuck KEY” is on the list twice.", row: 2 });
  });
  it("refuses a part without a name that still has a note", () => {
    expect(cleanItems([item("A"), item(" ", 1, "13 mm")], "approved")).toMatchObject({ ok: false, problem: "Give every part a name.", row: 1 });
  });
  it("follows the rules' length limits", () => {
    expect(cleanItems([item("x".repeat(ORDER_LIMITS.name))], "approved").ok).toBe(true);
    expect(cleanItems([item("x".repeat(ORDER_LIMITS.name + 1))], "approved")).toMatchObject({ ok: false, row: 0 });
    expect(cleanItems([item("A", 1, "n".repeat(ORDER_LIMITS.note))], "approved").ok).toBe(true);
    expect(cleanItems([item("A", 1, "n".repeat(ORDER_LIMITS.note + 1))], "approved")).toMatchObject({ ok: false, row: 0 });
  });
});

describe("buildDecision", () => {
  const me = person({ uid: "u7", displayName: "Field Technician" });
  it("builds exactly the fields the rules let a technician change, without the server time", () => {
    expect(buildDecision({ state: "approved", items: [item(" Chuck key ", 2, "13 mm")], note: "  From the usual shop. " }, me)).toEqual({
      ok: true,
      payload: { state: "approved", items: [item("Chuck key", 2, "13 mm")], note: "From the usual shop.", decidedBy: "u7", decidedByName: "Field Technician" },
    });
  });
  it("leaves the note out when there is none", () => {
    const built = buildDecision({ state: "rejected", items: [], note: "   " }, me);
    expect(built).toEqual({ ok: true, payload: { state: "rejected", items: [], decidedBy: "u7", decidedByName: "Field Technician" } });
  });
  it("refuses approving nothing, a long note, and a bad list", () => {
    expect(buildDecision({ state: "approved", items: [], note: "" }, me).ok).toBe(false);
    expect(buildDecision({ state: "rejected", items: [], note: "x".repeat(ORDER_LIMITS.decisionNote) }, me).ok).toBe(true);
    expect(buildDecision({ state: "rejected", items: [], note: "x".repeat(ORDER_LIMITS.decisionNote + 1) }, me)).toMatchObject({ ok: false, problem: "Keep the note under 500 characters." });
    expect(buildDecision({ state: "rejected", items: [item("A"), item("a")], note: "" }, me)).toMatchObject({ ok: false, row: 1 });
  });
});

describe("sorting and grouping", () => {
  const list = [
    order("d-old", { draftedAt: at(1) }),
    order("a-new", { state: "approved", draftedAt: at(2), decidedAt: at(50) }),
    order("d-new", { draftedAt: at(9) }),
    order("r-old", { state: "rejected", draftedAt: at(8), decidedAt: at(20) }),
    order("d-sending"),
    order("a-no-time", { state: "approved", draftedAt: at(3), decidedAt: null }),
  ];
  it("drafts first, newest first; then decided, most recently decided first (by when drafted if that time is missing)", () => {
    expect(sortOrders(list).map((o) => o.id)).toEqual(["d-sending", "d-new", "d-old", "a-new", "r-old", "a-no-time"]);
    const { drafts, decided } = groupOrders(list);
    expect(drafts.map((o) => o.id)).toEqual(["d-sending", "d-new", "d-old"]);
    expect(decided.map((o) => o.id)).toEqual(["a-new", "r-old", "a-no-time"]);
  });
  it("merges two lists, each order once, the later copy winning", () => {
    const merged = mergeOrders([order("a"), order("b")], [order("b", { reason: "fresh" })]);
    expect(merged.map((o) => [o.id, o.reason])).toEqual([["a", ""], ["b", "fresh"]]);
  });
  it("labels the state in words", () => {
    expect(stateLabel(order("a"))).toBe("Draft");
    expect(stateLabel(order("a", { state: "approved", decidedByName: "Sam" }))).toBe("Approved by Sam");
    expect(stateLabel(order("a", { state: "rejected", decidedByName: "" }))).toBe("Rejected by a technician");
  });
});
