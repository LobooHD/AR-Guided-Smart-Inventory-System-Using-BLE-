// What the order card does, with a fake repo: editing, deciding, and another technician deciding
// first. The card itself only draws this state.
import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures";
import { createFakeOrdersRepo } from "./fake-orders-repo";
import { OrderEditor } from "./order-editor";
import type { PartOrder } from "./orders-model";

const me = person({ uid: "u7", displayName: "Field Technician" });
const draft = (over: Partial<PartOrder> = {}): PartOrder => ({
  id: "order-c1", inspectionId: "c1", equipmentId: "eq", equipmentName: "Cordless drill", reason: "The chuck key is missing.",
  items: [{ name: "Chuck key", qty: 1, note: "13 mm" }, { name: "Battery pack", qty: 2, note: "" }],
  state: "draft", draftedAt: null, note: "", decidedBy: "", decidedByName: "", decidedAt: null, ...over,
});

function setup(order = draft()) {
  const repo = createFakeOrdersRepo([order]);
  let redraws = 0;
  const editor = new OrderEditor(order, { repo, me, onChange: () => redraws++ });
  return { repo, editor, redraws: () => redraws };
}
const keyOf = (editor: OrderEditor, i: number) => editor.rows[i]?.key ?? "";

describe("editing a draft", () => {
  it("starts from the assistant's parts", () => {
    const { editor } = setup();
    expect(editor.readOnly).toBe(false);
    expect(editor.rows.map((r) => [r.name, r.qty, r.note])).toEqual([["Chuck key", 1, "13 mm"], ["Battery pack", 2, ""]]);
  });

  it("steps quantities within 1 to 20 and redraws; typing a name does not redraw", () => {
    const { editor, redraws } = setup();
    const k = keyOf(editor, 0);
    editor.step(k, -1);
    expect(editor.rows[0]?.qty).toBe(1);
    editor.setQty(k, 25);
    expect(editor.rows[0]?.qty).toBe(20);
    editor.step(k, 1);
    expect(editor.rows[0]?.qty).toBe(20);
    editor.setQty(k, Number.NaN);
    expect(editor.rows[0]?.qty).toBe(1);
    const before = redraws();
    editor.rename(k, "Keyless chuck");
    expect(redraws()).toBe(before);
    expect(editor.rows[0]?.name).toBe("Keyless chuck");
  });

  it("removes and adds parts, refusing duplicates, blanks and a seventh", () => {
    const { editor } = setup();
    editor.remove(keyOf(editor, 1));
    expect(editor.rows.map((r) => r.name)).toEqual(["Chuck key"]);
    expect(editor.add("  ")).toBe(false);
    expect(editor.addProblem).toBe("Write the part's name first.");
    expect(editor.add(" chuck KEY ")).toBe(false);
    expect(editor.addProblem).toBe("That part is already on the list.");
    for (const name of ["B", "C", "D", "E", "F"]) expect(editor.add(name)).toBe(true);
    expect(editor.addProblem).toBeNull();
    expect(editor.canAdd).toBe(false);
    expect(editor.add("G")).toBe(false);
    expect(editor.rows).toHaveLength(6);
  });
});

describe("deciding", () => {
  it("approves the edited list once and shows the result when the order comes back", async () => {
    const { repo, editor } = setup();
    editor.step(keyOf(editor, 0), 1);
    editor.add("Side handle");
    editor.setNote(" Usual shop ");
    const done = editor.decide("approved");
    expect(editor.saving).toBe("approved");
    void editor.decide("rejected"); // a second press while saving does nothing
    expect(repo.decisions).toHaveLength(1);
    expect(repo.decisions[0]?.decision).toEqual({
      state: "approved",
      items: [{ name: "Chuck key", qty: 2, note: "13 mm" }, { name: "Battery pack", qty: 2, note: "" }, { name: "Side handle", qty: 1, note: "" }],
      note: " Usual shop ",
    });
    // Our own write comes back before the server confirms it: read-only, and not a conflict.
    editor.receive(draft({ state: "approved", decidedBy: "u7", decidedByName: "Field Technician" }));
    repo.settle();
    await done;
    expect(editor.readOnly).toBe(true);
    expect(editor.conflict).toBeNull();
    expect(editor.problem).toBeNull();
    expect(editor.saving).toBeNull();
  });

  it("does not send an approval with no parts, but sends a rejection with none", async () => {
    const { repo, editor } = setup(draft({ items: [{ name: "Chuck key", qty: 1, note: "" }] }));
    editor.remove(keyOf(editor, 0));
    await editor.decide("approved");
    expect(editor.problem).toBe("Add at least one part to approve, or reject the order.");
    expect(repo.decisions).toHaveLength(0);
    const done = editor.decide("rejected");
    expect(editor.problem).toBeNull();
    repo.settle();
    await done;
    expect(repo.decisions[0]?.decision.items).toEqual([]);
  });

  it("points at the part that is wrong", async () => {
    const { repo, editor } = setup();
    editor.rename(keyOf(editor, 1), "chuck key");
    await editor.decide("approved");
    expect(editor.problem).toBe("“chuck key” is on the list twice.");
    expect(editor.problemKey).toBe(keyOf(editor, 1));
    expect(repo.decisions).toHaveLength(0);
  });

  it("says a failed save in plain words and lets the technician try again", async () => {
    const { repo, editor } = setup();
    const done = editor.decide("approved");
    repo.settle({ code: "unavailable" });
    await done;
    expect(editor.problem).toBe("The order was not saved. Can't reach the server. Check your connection and try again.");
    expect(editor.saving).toBeNull();
    expect(editor.readOnly).toBe(false);
  });
});

describe("another technician decides first", () => {
  it("switches to read-only with who decided, and keeps nothing to save", async () => {
    const { repo, editor } = setup();
    editor.step(keyOf(editor, 0), 1);
    editor.receive(draft({ state: "rejected", decidedBy: "u9", decidedByName: "Sam Rivers" }));
    expect(editor.readOnly).toBe(true);
    expect(editor.conflict).toBe("Already decided by Sam Rivers");
    await editor.decide("approved");
    editor.step(keyOf(editor, 0), 1);
    expect(repo.decisions).toHaveLength(0);
  });

  it("while ours is saving: the refusal that follows is not shown on top of the conflict", async () => {
    const { repo, editor } = setup();
    const done = editor.decide("approved");
    editor.receive(draft({ state: "approved", decidedBy: "u9", decidedByName: "Sam Rivers" }));
    repo.settle({ code: "permission-denied" });
    await done;
    expect(editor.conflict).toBe("Already decided by Sam Rivers");
    expect(editor.problem).toBeNull();
  });

  it("when the refusal arrives first, the conflict replaces it", async () => {
    const { repo, editor } = setup();
    const done = editor.decide("approved");
    repo.settle({ code: "permission-denied" });
    await done;
    expect(editor.problem).toMatch(/^The order was not saved/);
    editor.receive(draft({ state: "approved", decidedBy: "u9", decidedByName: "Sam Rivers" }));
    expect(editor.problem).toBeNull();
    expect(editor.conflict).toBe("Already decided by Sam Rivers");
  });

  it("an order already decided when opened is simply read-only", () => {
    const { editor } = setup(draft({ state: "approved", decidedBy: "u9", decidedByName: "Sam Rivers" }));
    expect(editor.readOnly).toBe(true);
    expect(editor.conflict).toBeNull();
  });
});

describe("new copies of a draft", () => {
  it("replace the list while nothing was edited, and never overwrite edits", () => {
    const { editor } = setup();
    editor.receive(draft({ items: [{ name: "Brush set", qty: 1, note: "" }] }));
    expect(editor.rows.map((r) => r.name)).toEqual(["Brush set"]);
    editor.rename(keyOf(editor, 0), "Brushes");
    editor.receive(draft());
    expect(editor.rows.map((r) => r.name)).toEqual(["Brushes"]);
  });
});

describe("the fake repo", () => {
  it("pushes orders to watchers and stops when asked", () => {
    const repo = createFakeOrdersRepo();
    const seen: (string | null)[] = [];
    const stop = repo.watchOrderFor("c1", (o) => seen.push(o?.state ?? null), () => undefined);
    repo.put(draft());
    repo.put(draft({ state: "approved" }));
    stop();
    repo.put(draft({ state: "rejected" }));
    expect(seen).toEqual([null, "draft", "approved"]);
    expect(repo.watchers()).toBe(0);
  });
});
