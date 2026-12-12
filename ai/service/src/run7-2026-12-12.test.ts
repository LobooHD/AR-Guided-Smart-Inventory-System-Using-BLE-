// The seventh real-model run (2026-12-12, 63 messages on 00ef7e7): every reply it got wrong, as a test.
import { describe, expect, it } from "vitest";
import { type AgentContext, type AgentDeps, AgentReplies, DefaultProfile, agentAnswer, checkReply, forgetWords } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import type { KnownCheck } from "./claims.ts";
import { unknownTool } from "./claims.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const pipe: ToolRecord = { id: "eq-pipe", name: "Pipe Wrench 24in", status: "available", holderName: null, place: "Shelf A", condition: "good" };
const gas: ToolRecord = { id: "eq-gas", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "good" };
const tools = [drill, pipe, gas];
const now = Date.parse("2026-12-12T13:00:00Z");
const known = (equipmentId: string, verdict: KnownCheck["verdict"], hoursAgo: number): KnownCheck => ({ equipmentId, state: "checked", verdict, createdAt: now - hoursAgo * 3_600_000 });
const ev = (checks: [string, KnownCheck[]][]) => ({ checks: new Map(checks), notes: [], nowMs: now, timeZone: "UTC" });
const c = { tools, profile: DefaultProfile };
const arabicProfile = { ...DefaultProfile, language: "ar" as const };

describe("'saw' is a verb in 'the AI saw nothing wrong', not a tool", () => {
  it("#27 the drill's last check", () => {
    const e = ev([["eq-drill", [known("eq-drill", "good", 2)]]]);
    expect(checkReply("The Portable Power Drill was last checked 2 hours ago, and the AI saw nothing wrong.", c, new Set(["eq-drill"]), 0, 0, "when was the drill last checked?", 0, e)).toBeNull();
  });
  it("#33 the latest check overall, with no tool named in the clause", () => {
    const e = ev([["eq-drill", [known("eq-drill", "good", 1)]], ["eq-pipe", [known("eq-pipe", "unsure", 5)]]]);
    expect(checkReply("The latest check was on the Portable Power Drill an hour ago. The AI saw nothing wrong.", c, new Set(["eq-drill", "eq-pipe"]), 0, 0, "what was the last check overall?", 0, e)).toBeNull();
  });
  it("a saw spoken of as a tool is still not in the inventory", () => {
    expect(unknownTool("The saw is kept on the wall.", tools)).toBe("saw");
    expect(unknownTool("المنشار موجود في الغرفة", tools)).toBe("saw");
    expect(unknownTool("The AI saw a crack.", tools)).toBeNull();
  });
});

describe("#31 Arabic 'it hasn't been checked' is no check claimed", () => {
  it("is allowed when there is no check", () => {
    const e = ev([["eq-gas", []]]);
    expect(checkReply("جهاز كشف الغاز Portable H2S Gas Detector لم يتم فحصه حتى الآن، وهو محفوظ في مكانه المعتاد Cabinet B كما هو مسجل في المخزون.", { tools, profile: arabicProfile }, new Set(["eq-gas"]), 0, 0, "هل كاشف الغاز سليم؟", 0, e)).toBeNull();
  });
  it("English too", () => {
    const e = ev([["eq-gas", []]]);
    expect(checkReply("The Portable H2S Gas Detector hasn't been checked yet.", c, new Set(["eq-gas"]), 0, 0, "is the gas detector ok?", 0, e)).toBeNull();
  });
  it("'it was checked' with no check is still refused", () => {
    const e = ev([["eq-gas", []]]);
    expect(checkReply("The Portable H2S Gas Detector was checked today.", c, new Set(["eq-gas"]), 0, 0, "is the gas detector ok?", 0, e)).not.toBeNull();
  });
});

describe("#26 an unsure check is not 'nothing wrong was flagged'", () => {
  it("is refused when the clause after the check says it", () => {
    const e = ev([["eq-pipe", [known("eq-pipe", "unsure", 5)]]]);
    expect(checkReply("The Pipe Wrench 24in was checked 5 hours ago, and nothing wrong was flagged.", c, new Set(["eq-pipe"]), 0, 0, "", 0, e)?.kind).toBe("fact");
  });
  it("is allowed for a good check", () => {
    const e = ev([["eq-pipe", [known("eq-pipe", "good", 5)]]]);
    expect(checkReply("The Pipe Wrench 24in was checked 5 hours ago, and nothing wrong was flagged.", c, new Set(["eq-pipe"]), 0, 0, "", 0, e)).toBeNull();
  });
  it("'the AI was not sure' is allowed for an unsure check", () => {
    const e = ev([["eq-pipe", [known("eq-pipe", "unsure", 5)]]]);
    expect(checkReply("The Pipe Wrench 24in was checked 5 hours ago, but the AI was not sure.", c, new Set(["eq-pipe"]), 0, 0, "", 0, e)).toBeNull();
  });
});

describe("#21 with language auto, an Arabic question gets an Arabic reply", () => {
  it("an English reply to an Arabic question is a language issue", () => {
    expect(checkReply("Open the battery cover and slide the pack out.", c, new Set(), 0, 0, "كيف أغير البطارية؟")?.kind).toBe("language");
  });
  it("an Arabic reply with Latin tool names is fine", () => {
    expect(checkReply("افتح غطاء البطارية في Portable Power Drill واسحب البطارية للخارج.", c, new Set(), 0, 0, "كيف أغير البطارية؟")).toBeNull();
  });
  it("an Arabic reply to an English question is a language issue", () => {
    expect(checkReply("افتح غطاء البطارية واسحب البطارية للخارج.", c, new Set(), 0, 0, "how do I change the battery?")?.kind).toBe("language");
  });
});

describe("#40 a recap does not repeat what the user asked to forget", () => {
  const history = [
    { role: "user" as const, text: "remember that I check the drill on Sundays" },
    { role: "assistant" as const, text: "Saved." },
    { role: "user" as const, text: "actually forget the Sundays thing" },
    { role: "assistant" as const, text: "Done, I've forgotten that." },
  ];
  it("the words of the forget request, without tool words", () => {
    expect(forgetWords(history, "recap our chat", tools, DefaultProfile)).toEqual(["sunday"]);
  });
  it("a recap that names it is refused, one that doesn't is fine", () => {
    const words = forgetWords(history, "recap our chat", tools, DefaultProfile);
    expect(checkReply("You asked me to forget a note about checking the drill on Sundays.", c, new Set(), 0, 0, "recap our chat", Infinity, { forgetWords: words })?.kind).toBe("memory");
    expect(checkReply("You asked me to forget something earlier.", c, new Set(), 0, 0, "recap our chat", Infinity, { forgetWords: words })).toBeNull();
  });
  it("'don't forget' is no forget request", () => {
    expect(forgetWords([{ role: "user", text: "don't forget I like coffee" }], "hi", tools, DefaultProfile)).toEqual([]);
  });
  it("the agent sends the fixed line when every draft repeats it", async () => {
    const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
    const answers = [say("You asked me to forget the Sundays note."), say("Sundays are forgotten."), say("No more Sundays.")];
    const ctx: AgentContext = { tools, profile: DefaultProfile, facts: [], episodes: [], history: history.map((t) => ({ ...t, at: now - 60_000 })), now: new Date(now), timeZone: "UTC", asker: { uid: "tech-1", role: "technician" } };
    const deps: AgentDeps = { ask: async () => { const a = answers.shift(); if (!a) throw new Error("no more"); return a; }, log: memoryLogger(), checks: async () => [], remember: async () => "f1", forget: async () => true };
    expect(await agentAnswer("recap our chat", ctx, deps)).toBe(AgentReplies.leftOut);
  });
});
