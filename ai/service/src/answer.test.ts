import { describe, expect, it } from "vitest";
import { Replies, type ToolRecord, answerQuestion, choiceFrom, requestFor, sentenceFor, whichSentence } from "./answer.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { FreshMs, parsePlaces } from "./places.ts";

const places = parsePlaces({ places: [{ room: "workshop", name: "between receiver 4 and receiver 3", x: 3, z: 8 }, { room: "workshop", name: "middle of the room", x: 3, z: 4 }] });
const now = 10_000_000;
const tool = (more: Partial<ToolRecord> = {}): ToolRecord => ({
  id: "eq-1", name: "Torque Wrench", status: "available", holderName: null,
  position: { room: "workshop", x: 3, z: 4.2, confidence: 0.9, atMs: now - 1000 }, ...more,
});
const tools = [tool(), tool({ id: "eq-2", name: "Pipe Wrench", position: null })];
const reply = (calls: { name: string; arguments: string }[], text = ""): ChatAnswer => ({ text, toolCalls: calls, finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 5 });
const call = (id: unknown, name = "where_is") => ({ name, arguments: JSON.stringify({ equipmentId: id }) });

describe("requestFor", () => {
  it("lists every tool and closes the argument to real ids", () => {
    const request = requestFor("Where is it?", tools);
    expect(request.messages[0]?.content).toContain("eq-1: Torque Wrench\neq-2: Pipe Wrench");
    expect(request.messages[1]).toEqual({ role: "user", content: "Where is it?" });
    expect(JSON.stringify(request.tools)).toContain('"enum":["eq-1","eq-2"]');
  });
  it("gives the model no coordinates, place names or holders", () => {
    const text = JSON.stringify(requestFor("q", [tool({ status: "issued", holderName: "Dana" })]));
    expect(text).not.toMatch(/4\.2|middle of the room|Dana|workshop"/);
  });
});

describe("choiceFrom", () => {
  const which = (ids: unknown) => ({ name: "which_tool", arguments: JSON.stringify({ equipmentIds: ids }) });
  it("takes one where_is call for a real id", () => {
    expect(choiceFrom(reply([call("eq-2")]), tools)).toEqual({ kind: "tools", tools: [tools[1]], someMissing: false });
  });
  it("takes several where_is calls, in order, each tool once", () => {
    const choice = choiceFrom(reply([call("eq-2"), call("eq-1"), call("eq-2")]), tools);
    expect(choice.kind === "tools" && choice.tools.map((t) => t.id)).toEqual(["eq-2", "eq-1"]);
  });
  it("takes at most three tools", () => {
    const many = [1, 2, 3, 4].map((n) => tool({ id: `t${n}`, name: `T${n}` }));
    expect(choiceFrom(reply(many.slice(0, 3).map((t) => call(t.id))), many).kind).toBe("tools");
    expect(choiceFrom(reply(many.map((t) => call(t.id))), many)).toEqual({ kind: "too-many" });
  });
  it("keeps the real tools when another one asked about is missing", () => {
    const missing = { name: "not_in_inventory", arguments: "{}" };
    expect(choiceFrom(reply([call("eq-1"), missing]), tools)).toEqual({ kind: "tools", tools: [tools[0]], someMissing: true });
    expect(choiceFrom(reply([missing, call("eq-1"), missing]), tools)).toMatchObject({ kind: "tools", someMissing: true });
    expect(choiceFrom(reply([call("eq-9"), missing]), tools)).toEqual({ kind: "none" });
  });
  it("takes a which_tool call naming two to four real tools", () => {
    const choice = choiceFrom(reply([which(["eq-1", "eq-2"])]), tools);
    expect(choice.kind === "which" && choice.tools.map((t) => t.id)).toEqual(["eq-1", "eq-2"]);
    const many = [1, 2, 3, 4, 5].map((n) => tool({ id: `t${n}`, name: `T${n}` }));
    expect(choiceFrom(reply([which(["t1", "t2", "t3", "t4"])]), many).kind).toBe("which");
    expect(choiceFrom(reply([which(["t1", "t2", "t3", "t4", "t5"])]), many).kind).toBe("none");
  });
  it("takes not_in_inventory, with or without arguments", () => {
    expect(choiceFrom(reply([{ name: "not_in_inventory", arguments: "{}" }]), tools)).toEqual({ kind: "not-in-inventory" });
    expect(choiceFrom(reply([{ name: "not_in_inventory", arguments: "" }]), tools)).toEqual({ kind: "not-in-inventory" });
  });
  it.each([
    ["no call", reply([])],
    ["another function", reply([call("eq-1", "delete_tool")])],
    ["an unknown id", reply([call("eq-9")])],
    ["one unknown id among real ones", reply([call("eq-1"), call("eq-9")])],
    ["an id that is not text", reply([call(1)])],
    ["arguments that are not JSON", reply([{ name: "where_is", arguments: "{eq-1" }])],
    ["null arguments", reply([{ name: "where_is", arguments: "null" }])],
    ["where_is mixed with which_tool", reply([call("eq-1"), { name: "which_tool", arguments: '{"equipmentIds":["eq-1","eq-2"]}' }])],
    ["where_is mixed with an unknown function", reply([call("eq-1"), call("eq-1", "delete_tool")])],
    ["two not_in_inventory calls", reply([{ name: "not_in_inventory", arguments: "{}" }, { name: "not_in_inventory", arguments: "{}" }])],
    ["which_tool with one tool", reply([which(["eq-1"])])],
    ["which_tool with the same tool twice", reply([which(["eq-1", "eq-1"])])],
    ["which_tool with an unknown id", reply([which(["eq-1", "eq-9"])])],
    ["which_tool without a list", reply([which("eq-1")])],
  ])("does nothing for %s", (_name, answer) => {
    expect(choiceFrom(answer, tools)).toEqual({ kind: "none" });
  });
});

describe("whichSentence", () => {
  it("lists the inventory's own names", () => {
    expect(whichSentence(tools)).toBe("Which one do you mean: the Torque Wrench or the Pipe Wrench? Ask again with its name.");
    expect(whichSentence([...tools, tool({ id: "eq-3", name: "Gauge" })])).toBe("Which one do you mean: the Torque Wrench, the Pipe Wrench or the Gauge? Ask again with its name.");
  });
});

describe("sentenceFor", () => {
  it("names the place for a fresh position", () => {
    expect(sentenceFor(tool(), places, now)).toBe("The Torque Wrench is in this area: middle of the room. Use the AR view to find the exact spot.");
  });
  it("says last seen for an old position", () => {
    expect(sentenceFor(tool(), places, now + FreshMs)).toBe("The Torque Wrench was last seen a while ago in this area: middle of the room. Use the AR view to find the exact spot.");
  });
  it("adds who holds an issued tool", () => {
    expect(sentenceFor(tool({ status: "issued", holderName: "Dana" }), places, now)).toContain("middle of the room. It is issued to Dana. Use");
    expect(sentenceFor(tool({ status: "issued", holderName: null }), places, now)).toContain("It is issued to someone.");
  });
  it("only names the room when unsure, and says so when it knows nothing", () => {
    const unsure = tool({ position: { room: "workshop", x: 3, z: 4, confidence: 0.1, atMs: now } });
    expect(sentenceFor(unsure, places, now)).toBe("The Torque Wrench is somewhere in the workshop room, but I can't narrow it down. Use the AR view to find the exact spot.");
    expect(sentenceFor(unsure, places, now + FreshMs + 1)).toBe("The Torque Wrench was last seen somewhere in the workshop room, a while ago.");
    expect(sentenceFor(tool({ position: null }), places, now)).toBe("I have no position for the Torque Wrench yet.");
    expect(sentenceFor(tool({ position: null, status: "issued", holderName: "Dana" }), places, now)).toBe("I have no position for the Torque Wrench yet. It is issued to Dana.");
  });
  it("never prints a coordinate", () => {
    for (const t of [tool(), tool({ position: { room: "workshop", x: 3.123, z: 7.456, confidence: 0.2, atMs: 0 } })]) {
      expect(sentenceFor(t, places, now)).not.toMatch(/\d\.\d/);
    }
  });
});

describe("answerQuestion", () => {
  const deps = (ask: () => Promise<ChatAnswer>) => ({ ask, places, nowMs: now, log: memoryLogger() });
  it("answers from the template, whatever text the model adds", async () => {
    const d = deps(async () => reply([call("eq-1")], "It is on the roof at 9.9, 9.9."));
    expect(await answerQuestion("Where is the torque wrench?", tools, d)).toBe(sentenceFor(tool(), places, now));
    expect(d.log.lines[0]).toMatchObject({ kind: "model-choice", choice: "tools", tools: ["eq-1"], calls: 1 });
  });
  it("never passes on the model's own text", async () => {
    const d = deps(async () => reply([], "The wrench is in the car park."));
    expect(await answerQuestion("Tell me a joke", tools, d)).toBe(Replies.notUnderstood);
    expect(d.log.lines[0]).toMatchObject({ choice: "none", tools: [], calls: 0 });
  });
  it("answers for each tool asked about, one line each", async () => {
    const d = deps(async () => reply([call("eq-1"), call("eq-2")]));
    expect(await answerQuestion("Where are both wrenches?", tools, d)).toBe(`${sentenceFor(tool(), places, now)}\nI have no position for the Pipe Wrench yet.`);
  });
  it("answers for the real tool and says another is missing, and caps the number of tools", async () => {
    const d = deps(async () => reply([call("eq-1"), { name: "not_in_inventory", arguments: "{}" }]));
    expect(await answerQuestion("Where are the torque wrench and the hammer?", tools, d)).toBe(`${sentenceFor(tool(), places, now)}\n${Replies.partlyMissing}`);
    const many = [1, 2, 3, 4].map((n) => tool({ id: `t${n}`, name: `T${n}` }));
    expect(await answerQuestion("Where is every tool?", many, deps(async () => reply(many.map((t) => call(t.id)))))).toBe(Replies.tooMany);
  });
  it("asks which tool is meant, and says when a tool is not in the inventory", async () => {
    const which = deps(async () => reply([{ name: "which_tool", arguments: '{"equipmentIds":["eq-1","eq-2"]}' }]));
    expect(await answerQuestion("Where is the wrench?", tools, which)).toBe(whichSentence(tools));
    expect(which.log.lines[0]).toMatchObject({ choice: "which", tools: ["eq-1", "eq-2"] });
    const missing = deps(async () => reply([{ name: "not_in_inventory", arguments: "{}" }]));
    expect(await answerQuestion("Where is the drill?", tools, missing)).toBe(Replies.notInInventory);
  });
  it("says the model is down when it fails, and logs why", async () => {
    const d = deps(async () => { throw new Error("no answer within 1000 ms"); });
    expect(await answerQuestion("Where is it?", tools, d)).toBe(Replies.modelDown);
    expect(d.log.lines[0]).toMatchObject({ kind: "model-error", error: "Error: no answer within 1000 ms" });
  });
  it("does not call the model when there are no tools", async () => {
    let asked = 0;
    expect(await answerQuestion("Where?", [], deps(async () => { asked++; return reply([]); }))).toBe(Replies.noTools);
    expect(asked).toBe(0);
  });
});
