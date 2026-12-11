import { describe, expect, it } from "vitest";
import { Replies, type ToolRecord, answerQuestion, chosenTool, requestFor, sentenceFor } from "./answer.ts";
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

describe("chosenTool", () => {
  it("takes one where_is call for a real id", () => {
    expect(chosenTool(reply([call("eq-2")]), tools)?.id).toBe("eq-2");
  });
  it.each([
    ["no call", reply([])],
    ["two calls", reply([call("eq-1"), call("eq-2")])],
    ["another function", reply([call("eq-1", "delete_tool")])],
    ["an unknown id", reply([call("eq-9")])],
    ["an id that is not text", reply([call(1)])],
    ["arguments that are not JSON", reply([{ name: "where_is", arguments: "{eq-1" }])],
    ["empty arguments", reply([{ name: "where_is", arguments: "null" }])],
  ])("refuses %s", (_name, answer) => {
    expect(chosenTool(answer, tools)).toBeNull();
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
    expect(d.log.lines[0]).toMatchObject({ kind: "model-choice", tool: "eq-1", calls: 1 });
  });
  it("never passes on the model's own text", async () => {
    const d = deps(async () => reply([], "The wrench is in the car park."));
    expect(await answerQuestion("Tell me a joke", tools, d)).toBe(Replies.notUnderstood);
    expect(d.log.lines[0]).toMatchObject({ tool: null, calls: 0 });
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
