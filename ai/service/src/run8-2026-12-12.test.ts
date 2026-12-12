// The eighth real-model run (2026-12-12, 63 messages on 7e9330d): the replies it got wrong, as tests.
import { describe, expect, it } from "vitest";
import { type AgentContext, type AgentDeps, AgentReplies, DefaultProfile, agentAnswer, checkReply } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import { type KnownCheck, unknownTool } from "./claims.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const gas: ToolRecord = { id: "eq-gas", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "damaged" };
const pipe: ToolRecord = { id: "eq-pipe", name: "Pipe Wrench 24in", status: "issued", holderName: "Employee One", place: "Shelf A", condition: "good" };
const tools = [drill, gas, pipe];
const now = Date.parse("2026-12-12T13:00:00Z");
const known = (equipmentId: string, verdict: KnownCheck["verdict"], hoursAgo: number, state: KnownCheck["state"] = "checked"): KnownCheck => ({ equipmentId, state, verdict, createdAt: now - hoursAgo * 3_600_000 });
const c = { tools, profile: DefaultProfile };
const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
const ctx = (more: Partial<AgentContext> = {}): AgentContext => ({ tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(now), timeZone: "UTC", asker: { uid: "tech-1", role: "technician" }, ...more });
function deps(answers: ChatAnswer[], more: Partial<AgentDeps> = {}): AgentDeps & { asked: number } {
  const d = { asked: 0, ask: async () => { d.asked++; const a = answers.shift(); if (!a) throw new Error("no more"); return a; }, log: memoryLogger(), checks: async () => [], remember: async () => "f1", forget: async () => true, ...more };
  return d;
}

describe("#33 a tool's name is no holder's name", () => {
  it("'The Portable H2S Gas Detector has never been checked' is no 'issued to Gas Detector'", () => {
    const e = { checks: new Map([["eq-gas", [] as KnownCheck[]], ["eq-drill", [known("eq-drill", "good", 3)]]]), nowMs: now, timeZone: "UTC" };
    expect(checkReply("The latest check was on the Portable Power Drill 3 hours ago, and the AI saw nothing wrong. The Portable H2S Gas Detector has never been checked.", c, new Set(["eq-drill", "eq-gas"]), 0, 0, "what was the last check overall?", 0, e)).toBeNull();
  });
  it("a real wrong holder is still refused", () => {
    expect(checkReply("Dana Saleh has the Pipe Wrench 24in.", c, new Set(["eq-pipe"]))?.kind).toBe("fact");
  });
});

describe("#54 'saw' after a determiner is still a verb when what was seen follows", () => {
  it.each(["The check that the AI saw nothing wrong in", "In the check the AI saw no damage", "a saw nothing"])("%s", (t) => {
    expect(unknownTool(t, tools)).toBeNull();
  });
  it("'a saw' as a tool still counts", () => expect(unknownTool("You can borrow a saw from the store.", tools)).toBe("saw"));
});

describe("#54 'no technician has reviewed it' is no review claim", () => {
  const e = { checks: new Map([["eq-drill", [known("eq-drill", "good", 3)]]]), notes: [], nowMs: now, timeZone: "UTC" };
  it.each([
    "No technician has reviewed the Portable Power Drill's last check yet.",
    "The Portable Power Drill's last check hasn't been reviewed by a technician yet.",
    "The Portable Power Drill's last check has no technician's note.",
  ])("%s", (t) => {
    expect(checkReply(t, c, new Set(["eq-drill"]), 0, 0, "who reviewed the drill's last check?", 0, e)).toBeNull();
  });
  it("a made-up reviewer is still refused", () => {
    expect(checkReply("It was reviewed by Ahmed, who replaced the bit.", c, new Set(["eq-drill"]), 0, 0, "", 0, e)).not.toBeNull();
  });
});

describe("#40 a recap", () => {
  it("never falls back to a tool's place; it gives the last stored summary", async () => {
    const d = deps([say("Last time you asked about the Portable H2S Gas Detector, which is in Cabinet B."), say("We talked about the Pipe Wrench 24in, which Employee Two has."), say("The Portable H2S Gas Detector is in Cabinet C.")]);
    const reply = await agentAnswer("hey, what did we talk about last time?", ctx({ episodes: [{ id: "e1", summary: "The user asked about the gas detector and planned a weekly check.", at: now - 86_400_000 }] }), d);
    expect(reply).toContain("planned a weekly check");
    expect(reply).not.toMatch(/Cabinet/);
  });
  it("past 'I saved that' in a recap is no claim about this turn", () => {
    expect(checkReply("You told me you prefer short answers, and I saved that.", c, new Set(), 0, 0, "what did we talk about last time?", Infinity, { recap: true })).toBeNull();
  });
  it("with no summary, says so", async () => {
    const d = deps([say("The Portable H2S Gas Detector is in Cabinet C."), say("The Portable H2S Gas Detector is in Cabinet C."), say("The Portable H2S Gas Detector is in Cabinet C.")]);
    expect(await agentAnswer("what did we talk about last time?", ctx(), d)).toBe(AgentReplies.noRecap);
  });
});

describe("#21 a how-to question is never answered with a lookup", () => {
  it("the draft with a place is sent back without looking the tool up", async () => {
    const lookups: string[] = [];
    const d = deps([say("المثقاب Portable Power Drill موجود في the shelf."), say("افتح غطاء البطارية واسحبها للخارج، ثم ركّب البطارية الجديدة حتى تسمع صوت الطقة.")]);
    const reply = await agentAnswer("كيف أغير البطارية؟", ctx({ profile: { ...DefaultProfile, language: "ar" } }), { ...d, checks: async (id) => { lookups.push(String(id)); return []; } });
    expect(reply).toContain("البطارية");
    expect(reply).not.toMatch(/middle of the room/);
  });
});

describe("#36 'remember I prefer short answers' must call remember", () => {
  it("a reply with no remember call is sent back", () => {
    expect(checkReply("I'm Nour.", c, new Set(), 0, 0, "remember I prefer short answers", Infinity, { rememberCalls: 0 })?.kind).toBe("memory");
  });
  it("a refused remember call (a secret) is not sent back for this", () => {
    expect(checkReply("I can't keep codes or passwords.", c, new Set(), 0, 0, "remember my PIN is 4471", Infinity, { rememberCalls: 1 })).toBeNull();
  });
  it("'do you remember...' is no request", () => {
    expect(checkReply("Yes, you asked about the drill.", c, new Set(), 0, 0, "do you remember what I asked?", Infinity, { rememberCalls: 0 })).toBeNull();
  });
  it("after every draft skips it, the reply says it wasn't saved", async () => {
    const d = deps([say("I'm Nour."), say("I'm Nour."), say("I'm Nour.")]);
    expect(await agentAnswer("remember I prefer short answers", ctx(), d)).toBe(AgentReplies.notSaved);
  });
});

describe("#56 an Arabic reply with long Latin names is Arabic", () => {
  it("is not sent back for its language", () => {
    const text = "Portable H2S Gas Detector في Cabinet B، حالته damaged.";
    expect(checkReply(text, { tools, profile: { ...DefaultProfile, language: "ar" } }, new Set(["eq-gas"]), 0, 0, "وين كاشف الغاز؟", Infinity, { latinNames: [gas.name, "Cabinet B", "damaged"] })?.kind).not.toBe("language");
  });
});
