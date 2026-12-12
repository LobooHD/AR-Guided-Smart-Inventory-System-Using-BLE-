// Part orders: the assistant drafts, a technician decides (Salem, 2026-12-12).
import { describe, expect, it } from "vitest";
import type { ToolRecord } from "./answer.ts";
import type { CheckPhotos, Label } from "./inspect.ts";
import type { ChatAnswer, ChatRequest } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { type OrderDraft, OrderLimits, itemsFrom, proposeParts } from "./orders.ts";
import { createService } from "./service.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const text = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });

describe("itemsFrom", () => {
  it("keeps clean, capped, unique items", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `Part ${i}`, qty: 1, note: "" }));
    expect(itemsFrom(JSON.stringify({ items: many }))).toHaveLength(OrderLimits.items);
    expect(itemsFrom(JSON.stringify({ items: [{ name: "  Chuck   key ", qty: 0, note: "x".repeat(300) }, { name: "chuck key", qty: 2, note: "" }] })))
      .toEqual([{ name: "Chuck key", qty: 1, note: "x".repeat(OrderLimits.note) }]);
    expect(itemsFrom(JSON.stringify({ items: [{ name: "Battery", qty: 99, note: "" }] }))[0]?.qty).toBe(OrderLimits.qty);
  });
  it("gives nothing for broken or empty answers", () => {
    expect(itemsFrom("not json")).toEqual([]);
    expect(itemsFrom(JSON.stringify({ items: "x" }))).toEqual([]);
    expect(itemsFrom(JSON.stringify({ items: [{ qty: 1 }] }))).toEqual([]);
  });
});

describe("proposeParts", () => {
  it("asks with the tool, the problem and the instructions, and a schema", async () => {
    const asked: ChatRequest[] = [];
    const items = await proposeParts("Portable Power Drill", "The drill bit is missing from the chuck", "Keep a spare bit set.", {
      ask: async (r) => { asked.push(r); return text(JSON.stringify({ items: [{ name: "Drill bit set", qty: 1, note: "HSS, 1-10 mm" }] })); }, log: memoryLogger(),
    });
    expect(items).toEqual([{ name: "Drill bit set", qty: 1, note: "HSS, 1-10 mm" }]);
    expect(asked[0]?.schema?.name).toBe("part_order");
    expect(JSON.stringify(asked[0]?.messages)).toMatch(/missing from the chuck/);
    expect(JSON.stringify(asked[0]?.messages)).toMatch(/spare bit set/);
  });
  it("gives nothing when the model fails", async () => {
    expect(await proposeParts("Drill", "x", "", { ask: async () => { throw new Error("down"); }, log: memoryLogger() })).toEqual([]);
  });
});

describe("the service drafts an order after a check that needs a look", () => {
  function setup(verdict: "damaged" | "good", parts: unknown) {
    const orders: OrderDraft[] = [];
    const labels: Label[] = [];
    const check: CheckPhotos = { photo: new Uint8Array([1]), reference: new Uint8Array([2]), equipmentId: "eq-drill", instructions: "Spare bits in the drawer." };
    let call = 0;
    const service = createService({
      log: memoryLogger(), now: () => 0, mode: "agent", modelUp: async () => true,
      ask: async () => (call++ === 0 ? text(JSON.stringify({ verdict, findings: verdict === "damaged" ? ["The drill bit is missing"] : [] })) : text(JSON.stringify(parts))),
      store: {
        async tools() { return [drill]; }, async answered() { return false; }, async reply() { return true; }, async heartbeat() {},
        async check() { return check; }, async label(_id, l) { labels.push(l); }, async draftOrder(o) { orders.push(o); return true; },
      },
    });
    return { service, orders, labels };
  }
  it("writes one draft with the parts", async () => {
    const s = setup("damaged", { items: [{ name: "Drill bit set", qty: 1, note: "" }] });
    s.service.submitCheck("k1");
    await s.service.idle();
    expect(s.labels[0]?.verdict).toBe("attention");
    expect(s.orders).toEqual([{ id: "order-k1", inspectionId: "k1", equipmentId: "eq-drill", equipmentName: "Portable Power Drill", reason: s.labels[0]?.aiSaw, items: [{ name: "Drill bit set", qty: 1, note: "" }] }]);
  });
  it("writes none for a good check or when no part is needed", async () => {
    const good = setup("good", { items: [{ name: "x", qty: 1, note: "" }] });
    good.service.submitCheck("k2");
    await good.service.idle();
    expect(good.orders).toEqual([]);
    const none = setup("damaged", { items: [] });
    none.service.submitCheck("k3");
    await none.service.idle();
    expect(none.orders).toEqual([]);
  });
});
