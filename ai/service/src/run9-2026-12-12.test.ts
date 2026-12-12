// The ninth real-model run (2026-12-12, b1ae669): "which tools need maintenance?" lost the damaged tool.
import { describe, expect, it } from "vitest";
import { DefaultProfile, checkReply } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import type { KnownCheck } from "./claims.ts";

const gas: ToolRecord = { id: "eq-gas", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "damaged" };
const pipe: ToolRecord = { id: "eq-pipe", name: "Pipe Wrench 24in", status: "available", holderName: null, place: "Shelf A", condition: "good" };
const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const tools = [gas, pipe, drill];
const now = Date.parse("2026-12-12T13:00:00Z");
const pipeCheck: KnownCheck = { equipmentId: "eq-pipe", state: "checked", verdict: "unsure", createdAt: now - 5 * 3_600_000 };
const e = { checks: new Map<string, KnownCheck[]>([["eq-gas", []], ["eq-pipe", [pipeCheck]], ["eq-drill", []]]), notes: [], nowMs: now, timeZone: "UTC" };
const all = new Set(tools.map((t) => t.id));
const check = (t: string) => checkReply(t, { tools, profile: DefaultProfile }, all, 0, 0, "which tools need maintenance?", 0, e);

describe("#32 the drafts the run saw, all true", () => {
  it.each([
    "The Portable H2S Gas Detector is the one that needs attention — it's marked as damaged and has never been checked. The other tools are all in good condition.",
    "The only one that needs attention is the Portable H2S Gas Detector — it's marked as damaged and has never been checked. The rest are in good condition.",
    "The Portable H2S Gas Detector is the one that needs attention — it's marked as damaged and has never been checked, so a technician should look at it. The rest are in good condition. The Pipe Wrench 24in's last check (5 hours ago) was inconclusive.",
  ])("%s", (t) => expect(check(t)).toBeNull());
});

describe("'never checked' and 'the others' are still compared", () => {
  it("'never been checked' for a tool with a check is refused", () => {
    expect(check("The Pipe Wrench 24in has never been checked.")?.kind).toBe("fact");
  });
  it("'the others are in good condition' when one of them is damaged is refused", () => {
    expect(check("The Portable Power Drill is fine. The other tools are all in good condition.")?.kind).toBe("fact");
  });
  it("Arabic 'لم يُفحص' for a tool with no check is fine", () => {
    expect(checkReply("جهاز Portable H2S Gas Detector تالف ولم يُفحص بعد، ويحتاج إلى نظرة من فني.", { tools, profile: DefaultProfile }, all, 0, 0, "", 0, e)).toBeNull();
  });
});

import { type AgentContext, type AgentDeps, agentAnswer, safeSentences } from "./agent.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";

describe("#21 a list that loses a step is renumbered", () => {
  it("keeps one step per line, numbered 1, 2, 3", () => {
    const text = "1. Open the cover.\n2. The drill is on Shelf Z.\n3. Slide the battery out.\n4. Push the new one in.";
    expect(safeSentences(text, { tools, profile: DefaultProfile }, all, { evidence: e })).toBe("1. Open the cover.\n2. Slide the battery out.\n3. Push the new one in.");
  });
});

describe("#32 a fallback that drops the damaged tool puts it back, written by code", () => {
  it("names the gas detector as damaged and never checked", async () => {
    const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
    const bad = "The Portable H2S Gas Detector is in good condition. The Pipe Wrench 24in's last check was inconclusive.";
    const answers = [say(bad), say(bad), say(bad)];
    const ctx: AgentContext = { tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(now), timeZone: "UTC", asker: { uid: "tech-1", role: "technician" } };
    const deps: AgentDeps = {
      ask: async () => { const a = answers.shift(); if (!a) throw new Error("no more"); return a; }, log: memoryLogger(),
      checks: async (id) => (id === "eq-pipe" || id === undefined ? [{ equipmentId: "eq-pipe", state: "checked", verdict: "unsure", aiSaw: "", note: "", requestedByName: "Employee One", reviewedByName: "", createdAt: now - 5 * 3_600_000 }] : []),
      remember: async () => "f1", forget: async () => true,
    };
    const reply = await agentAnswer("which tools need maintenance?", ctx, deps);
    expect(reply).toMatch(/Portable H2S Gas Detector is marked damaged/);
  });
});

describe("run 10 #21: an Arabic how-to sent back for a tool fact is answered in Arabic", () => {
  it("the note that sends the draft back asks for Arabic", async () => {
    const asked: string[] = [];
    const answers = [
      { text: "The Portable Power Drill is in the middle of the room. Open the battery cover.", toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 },
      { text: "افتح غطاء البطارية واسحبها، ثم ركّب البطارية الجديدة.", toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 },
    ];
    const drill = { id: "eq-drill", name: "Portable Power Drill", status: "available" as const, holderName: null, place: "middle of the room", condition: "good" as const };
    const reply = await agentAnswer("كيف أغير البطارية؟", { tools: [drill], profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(0), timeZone: "UTC", asker: { uid: "t", role: "technician" } }, {
      ask: async (r) => { asked.push(JSON.stringify(r.messages.at(-1))); const a = answers.shift(); if (!a) throw new Error("no more"); return a; },
      log: memoryLogger(), checks: async () => [], remember: async () => "f", forget: async () => true,
    });
    expect(reply).toContain("البطارية");
    expect(asked[1]).toMatch(/Write the answer in Arabic/);
  });
});
