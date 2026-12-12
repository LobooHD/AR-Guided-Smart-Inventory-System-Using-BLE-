import { describe, expect, it } from "vitest";
import { Replies, type ToolRecord, answerQuestion, choiceFrom, requestFor, sentenceFor, whichSentence } from "./answer.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const tool = (more: Partial<ToolRecord> = {}): ToolRecord => ({
  id: "eq-1", name: "Torque Wrench", status: "available", holderName: null, place: "in the corner by receiver 4", ...more,
});
const tools = [tool(), tool({ id: "eq-2", name: "Pipe Wrench", place: null })];
const reply = (calls: { name: string; arguments: string }[], text = ""): ChatAnswer => ({ text, toolCalls: calls, finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 5 });
const call = (id: unknown, name = "where_is") => ({ name, arguments: JSON.stringify({ equipmentId: id }) });

describe("requestFor", () => {
  it("puts the last messages of the chat before the question, so a follow-up makes sense", () => {
    const history = Array.from({ length: 8 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `m${i}` }));
    const request = requestFor("the drill", tools, history);
    expect(request.messages.slice(1).map((m) => m.content)).toEqual(["m2", "m3", "m4", "m5", "m6", "m7", "the drill"]);
  });
  it("lists every tool and closes the argument to real ids", () => {
    const request = requestFor("Where is it?", tools);
    expect(request.messages[0]?.content).toContain("eq-1: Torque Wrench\neq-2: Pipe Wrench");
    expect(request.messages[1]).toEqual({ role: "user", content: "Where is it?" });
    expect(JSON.stringify(request.tools)).toContain('"enum":["eq-1","eq-2"]');
  });
  it("gives the model no place names or holders", () => {
    const text = JSON.stringify(requestFor("q", [tool({ status: "issued", holderName: "Dana" })]));
    expect(text).not.toMatch(/corner by receiver|Dana/);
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
  it("takes a which_tool call naming two to eight real tools", () => {
    const choice = choiceFrom(reply([which(["eq-1", "eq-2"])]), tools);
    expect(choice.kind === "which" && choice.tools.map((t) => t.id)).toEqual(["eq-1", "eq-2"]);
    const many = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => tool({ id: `t${n}`, name: `T${n}` }));
    const ids = (n: number) => many.slice(0, n).map((t) => t.id);
    expect(choiceFrom(reply([which(ids(8))]), many).kind).toBe("which");
    expect(choiceFrom(reply([which(ids(9))]), many).kind).toBe("none");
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
  it("gives the tool's assigned place word for word", () => {
    expect(sentenceFor(tool())).toBe("The Torque Wrench is kept here: in the corner by receiver 4.");
    expect(sentenceFor(tool({ place: "middle of the room" }))).toContain("is kept here: middle of the room.");
  });
  it("adds who holds an issued tool", () => {
    expect(sentenceFor(tool({ status: "issued", holderName: "Dana" }))).toBe("The Torque Wrench is kept here: in the corner by receiver 4. It is issued to Dana right now.");
    expect(sentenceFor(tool({ status: "issued", holderName: null }))).toContain("It is issued to someone right now.");
  });
  it("says so when no place is set", () => {
    expect(sentenceFor(tool({ place: null }))).toBe("The Torque Wrench has no place set yet.");
    expect(sentenceFor(tool({ place: null, status: "issued", holderName: "Dana" }))).toBe("The Torque Wrench has no place set yet. It is issued to Dana right now.");
  });
});

describe("answerQuestion", () => {
  const deps = (ask: () => Promise<ChatAnswer>) => ({ ask, log: memoryLogger() });
  it("answers from the template, whatever text the model adds", async () => {
    const d = deps(async () => reply([call("eq-1")], "It is on the roof at 9.9, 9.9."));
    expect(await answerQuestion("Where is the torque wrench?", tools, d)).toBe(sentenceFor(tool()));
    expect(d.log.lines[0]).toMatchObject({ kind: "model-choice", choice: "tools", tools: ["eq-1"], calls: 1 });
  });
  it("never passes on the model's own text", async () => {
    const d = deps(async () => reply([], "The wrench is in the car park."));
    expect(await answerQuestion("Tell me a joke", tools, d)).toBe(Replies.notUnderstood);
    expect(d.log.lines[0]).toMatchObject({ choice: "none", tools: [], calls: 0 });
  });
  it("replies to small talk in the model's words, but never with a tool or place in it", async () => {
    const says = (text: string) => deps(async () => ({ ...reply([]), text }));
    expect(await answerQuestion("thank you", tools, says("You're welcome! Ask me any time where a tool is kept."))).toBe("You're welcome! Ask me any time where a tool is kept.");
    expect(await answerQuestion("hi", tools, says("<think>greeting</think>Hello! How can I help?"))).toBe("Hello! How can I help?");
    expect(await answerQuestion("thanks", tools, says("No problem, the wrench is in the corner."))).toBe(Replies.notUnderstood);
    expect(await answerQuestion("ok", tools, says("The Torque Wrench is on the shelf."))).toBe(Replies.notUnderstood);
    expect(await answerQuestion("ok", tools, says("It's located over there."))).toBe(Replies.notUnderstood);
    expect(await answerQuestion("ok", tools, says("x".repeat(301)))).toBe(Replies.notUnderstood);
    expect(await answerQuestion("ok", tools, says("NONE"))).toBe(Replies.notUnderstood);
  });
  it("answers for each tool asked about, one line each", async () => {
    const d = deps(async () => reply([call("eq-1"), call("eq-2")]));
    expect(await answerQuestion("Where are both wrenches?", tools, d)).toBe(`${sentenceFor(tool())}\nThe Pipe Wrench has no place set yet.`);
  });
  it("answers for the real tool and says another is missing, and caps the number of tools", async () => {
    const d = deps(async () => reply([call("eq-1"), { name: "not_in_inventory", arguments: "{}" }]));
    expect(await answerQuestion("Where are the torque wrench and the hammer?", tools, d)).toBe(`${sentenceFor(tool())}\n${Replies.partlyMissing}`);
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
