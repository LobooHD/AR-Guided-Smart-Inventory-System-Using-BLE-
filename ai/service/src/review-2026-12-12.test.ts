// The code review of 2026-12-12 (Opus reviewer): each case was a proven bug, and now guards its fix.
import { describe, expect, it } from "vitest";
import {
  type AgentContext, type AgentDeps, type CheckRecord, DefaultProfile, agentAnswer, canRemember, checkReply, sameFact, summarizeSession,
} from "./agent.ts";
import { Replies, type ToolRecord } from "./answer.ts";
import type { ChatAnswer, ChatRequest } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { createService, type Store } from "./service.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const torque: ToolRecord = { id: "eq-tw", name: "Torque Wrench", status: "issued", holderName: "Dana Saleh", place: "cabinet B" };
const gas: ToolRecord = { id: "eq-gas", name: "Gas Detector", status: "available", holderName: null, place: "North wall", condition: "damaged" };
const tools = [drill, torque, gas];
const c = { tools, profile: DefaultProfile };
const ctx = (more: Partial<AgentContext> = {}): AgentContext => ({
  tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date("2026-12-12T10:00:00Z"), timeZone: "Asia/Riyadh", ...more,
});
const text = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 5 });
const calls = (...cs: [string, unknown][]): ChatAnswer => ({
  text: "", toolCalls: cs.map(([name, a], i) => ({ id: `c${i}`, name, arguments: JSON.stringify(a) })), finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 5,
});
function model(...answers: ChatAnswer[]) {
  const requests: ChatRequest[] = [];
  return { requests, ask: async (r: ChatRequest) => { requests.push(structuredClone(r)); const n = answers.shift(); if (!n) throw new Error("no more"); return n; } };
}
const check = (more: Partial<CheckRecord> = {}): CheckRecord => ({
  equipmentId: "eq-drill", state: "checked", verdict: "attention", aiSaw: "cracked housing", note: "", requestedByName: "Other Employee", reviewedByName: "",
  createdAt: Date.parse("2026-12-12T08:00:00Z"), ...more,
});
function deps(ask: AgentDeps["ask"], more: Partial<AgentDeps> = {}): AgentDeps {
  return { ask, log: memoryLogger(), checks: async (id, n) => [check({ equipmentId: id ?? "eq-drill" })].slice(0, n), remember: async () => "f1", forget: async () => true, ...more };
}
const looked = (...ids: string[]) => new Set(ids);

describe("R1 checkReply never compares a stated condition / verdict with the lookup", () => {
  it("rejects 'damaged' for a tool whose record says good", () => {
    expect(checkReply("The Portable Power Drill is damaged and needs repair, don't use it.", c, looked("eq-drill"))).not.toBeNull();
  });
  it("rejects 'good condition' for a tool whose record says damaged", () => {
    expect(checkReply("The Gas Detector is in good condition, go ahead.", c, looked("eq-gas"))).not.toBeNull();
  });
  it("rejects 'AI saw nothing wrong' when the latest check said attention", () => {
    expect(checkReply("Its last check was fine: the AI saw nothing wrong.", c, looked("eq-drill"))).not.toBeNull();
  });
});

describe("R2 holder statements other than 'issued to <Name>' are never compared", () => {
  it("rejects 'nobody has it' for a tool issued to Dana", () => {
    expect(checkReply("Nobody has the Torque Wrench right now, it is available.", c, looked("eq-tw"))).not.toBeNull();
  });
  it("rejects 'Sara has it' when Dana has it", () => {
    expect(checkReply("Sara has the Torque Wrench at the moment.", c, looked("eq-tw"))).not.toBeNull();
  });
});

describe("R3 places / holders are checked against ALL looked-up tools, not the tool they are said of", () => {
  it("rejects the drill's place given for the torque wrench", () => {
    expect(checkReply("The Torque Wrench is kept in the middle of the room.", c, looked("eq-drill", "eq-tw"))).not.toBeNull();
  });
  it("rejects the torque wrench's holder given for the drill", () => {
    expect(checkReply("The Portable Power Drill is issued to Dana Saleh.", c, looked("eq-drill", "eq-tw"))).not.toBeNull();
  });
});

describe("R4 a pronoun 'it's damaged' with nothing looked up passes", () => {
  it("checkReply flags it", () => {
    expect(checkReply("Yes, it's damaged, so don't use it.", c, looked())).not.toBeNull();
  });
  it("end to end: a follow-up whose previous turns named no tool gets the damage claim sent", async () => {
    const m = model(text("Yes, it's broken. Don't use it until it's repaired."));
    const reply = await agentAnswer("is it broken?", ctx({ history: [{ role: "user", text: "hi" }, { role: "assistant", text: "Hello! How can I help?" }] }), deps(m.ask));
    expect(reply).not.toMatch(/broken/);
  });
});

describe("R5 Arabic replies bypass every fact check", () => {
  it("flags 'the drill is damaged' in Arabic with nothing looked up", () => {
    expect(checkReply("المثقاب Portable Power Drill تالف، لا تستخدمه.", c, looked())).not.toBeNull();
  });
  it("flags an invented place in Arabic", () => {
    expect(checkReply("الـ Torque Wrench موجود في الخزانة رقم 7 ومع سارة.", c, looked())).not.toBeNull();
  });
});

describe("R6 place-code and location-wording gaps", () => {
  const shelf12: ToolRecord = { id: "eq-s", name: "Socket Set", status: "available", holderName: null, place: "Shelf 12" };
  it("rejects 'Shelf 1' for a tool on Shelf 12 (substring match)", () => {
    expect(checkReply("Grab it from Shelf 1.", { tools: [shelf12], profile: DefaultProfile }, looked("eq-s"))).not.toBeNull();
  });
  it("rejects an invented 'Cabinet C3'", () => {
    expect(checkReply("Grab the Portable Power Drill from Cabinet C3.", c, looked("eq-drill"))).not.toBeNull();
  });
  it("rejects a wrong wall when no other tool is kept there", () => {
    expect(checkReply("The Gas Detector? It's over by the south wall.", c, looked("eq-gas"))).not.toBeNull();
  });
});

describe("R7 invented technician notes slip past the note check", () => {
  it("flags a note when no check has one (notes = 0)", () => {
    expect(checkReply("Salem's note on the last check says the bit was replaced.", c, looked("eq-drill"), 0, 0, "", 0)).not.toBeNull();
  });
});

describe("R8 memory claims", () => {
  it("does not let 'I've saved that' through when remember was refused (secret)", async () => {
    const m = model(calls(["remember", { fact: "Their PIN is 4471" }]), text("Got it, I've saved that."));
    const reply = await agentAnswer("remember my PIN is 4471", ctx(), deps(m.ask));
    expect(reply).not.toMatch(/saved/);
  });
  it("does not let 'Noted, I'll remember' through when memory is OFF", () => {
    expect(checkReply("Noted, I'll remember that you work nights.", { tools, profile: { ...DefaultProfile, memoryOn: false } }, looked())).not.toBeNull();
  });
  it("canRemember refuses door codes and lock combinations", () => {
    expect(canRemember("The store room door code is 4471")).toBe(false);
    expect(canRemember("My locker combination is 12-34-56")).toBe(false);
  });
  it("sameFact does not treat a negation as the same fact", () => {
    expect(sameFact("The user does not use the metric torque wrench", "The user does use the metric torque wrench")).toBe(false);
  });
  it("summarizeSession does not re-save a fact the user asked to forget in that session", async () => {
    const m = model(text(JSON.stringify({ summary: "The user asked to forget their shift.", facts: ["Works the night shift."] })));
    const s = await summarizeSession([
      { role: "user", text: "Remember I work the night shift" }, { role: "assistant", text: "Saved." },
      { role: "user", text: "Actually forget that I work the night shift" }, { role: "assistant", text: "Done, I've forgotten it." },
    ], [], { ask: m.ask, log: memoryLogger() });
    expect(s?.facts).toEqual([]);
  });
});

describe("R9 canned strict-mode help line still drives the follow-up lookup", () => {
  it("'is it ok?' after the canned help line does not look up the torque wrench", async () => {
    const tw: ToolRecord = { id: "eq-tw", name: "Torque Wrench", status: "available", holderName: null, place: "cabinet B" };
    const m = model(text("Which tool do you mean?"));
    await agentAnswer("is it ok?", ctx({ tools: [drill, tw], history: [{ role: "user", text: "hey" }, { role: "assistant", text: Replies.notUnderstood }] }), deps(m.ask));
    expect(JSON.stringify(m.requests[0]?.messages)).not.toContain("cabinet B");
  });
});

describe("R10 past_checks hands any user other people's check records", () => {
  it("an employee asking about problems gets other requesters' names and AI findings", async () => {
    const m = model(text("ok"));
    await agentAnswer("what were the latest checks?", ctx(), deps(m.ask));
    expect(JSON.stringify(m.requests[0]?.messages)).not.toContain("Other Employee");
  });
});

describe("R11 fallback template is unbounded (rules cap replies at 2000)", () => {
  it("keeps the fallback within 2000 chars", async () => {
    const many: ToolRecord[] = Array.from({ length: 20 }, (_, i) => ({
      id: `t${i}`, name: `Calibrated Hydraulic Torque Multiplier Number ${i} With Extension Kit And Case`, status: "issued", holderName: "A Very Long Holder Name Here", place: `Workshop annex, back wall, large steel cabinet number ${i}`,
    }));
    const ids = many.map((t) => t.id);
    const bad = text("It is kept on Shelf Z.");
    const m = model(calls(["tool_info", { equipmentIds: ids.slice(0, 5) }], ["tool_info", { equipmentIds: ids.slice(5, 10) }], ["tool_info", { equipmentIds: ids.slice(10, 15) }], ["tool_info", { equipmentIds: ids.slice(15, 20) }]), bad, bad, bad);
    const reply = await agentAnswer("where are the torque multipliers?", ctx({ tools: many }), deps(m.ask));
    expect(reply.length).toBeLessThanOrEqual(2000);
  });
});

describe("R12 a transient store error leaves the question unanswered forever", () => {
  it("answers (or retries) after store.tools() failed once", async () => {
    let fail = true;
    const replies: string[] = [];
    const store: Store = {
      async tools() { if (fail) { fail = false; throw new Error("unavailable"); } return [drill]; },
      async answered() { return false; },
      async reply(_q, t) { replies.push(t); return true; },
      async heartbeat() {}, async check() { return null; }, async label() {},
    };
    const s = createService({ store, log: memoryLogger(), now: () => 0, modelUp: async () => true, ask: async () => text("Hello!") });
    s.submit({ uid: "u1", id: "q1", text: "hi" });
    await s.idle();
    s.submit({ uid: "u1", id: "q1", text: "hi" }); // the listener will not even redeliver it; this is the best case
    await s.idle();
    expect(replies.length).toBe(1);
  });
});

describe("R13 'any problems/issues lately?' is not treated as a checks question, and a blanket 'all fine' passes", () => {
  it("does not send 'all the tools are in good shape' without reading any check", async () => {
    const m = model(text("No issues lately, all the tools are in good shape."));
    const reply = await agentAnswer("any issues lately?", ctx(), deps(m.ask));
    expect(reply).not.toMatch(/good shape/);
  });
});

describe("R14 a question about a tool NOT in the inventory gets the previous tool looked up", () => {
  const history = [{ role: "user" as const, text: "where's the drill?" }, { role: "assistant" as const, text: "The Portable Power Drill is kept in the middle of the room." }];
  it("does not hand the drill's facts to a question about a hammer", async () => {
    const m = model(text("The hammer is kept in the middle of the room."));
    const reply = await agentAnswer("where is the hammer?", ctx({ history }), deps(m.ask));
    expect(reply).not.toMatch(/hammer is kept in the middle/);
  });
});
