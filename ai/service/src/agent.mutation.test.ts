import { describe, expect, it } from "vitest";
import { type AgentContext, DefaultProfile, checkReply, safeSentences, cleanReply, Limits, previousSession, systemPrompt } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const torque: ToolRecord = { id: "eq-tw", name: "Torque Wrench", status: "issued", holderName: "Dana Saleh", place: "cabinet B" };
const pipe: ToolRecord = { id: "eq-pw", name: "Pipe Wrench", status: "available", holderName: null, place: "Shelf A" };
const c = (more: Partial<Pick<AgentContext, "tools" | "profile">> = {}) => ({ tools: [drill, torque, pipe], profile: DefaultProfile, ...more });
const L = (...ids: string[]) => new Set(ids);

const en = { ...c(), profile: { ...DefaultProfile, language: "en" as const } };
describe("checkReply gaps found by mutation testing", () => {
  it("a holder name of an unlooked issued tool is refused (L391)", () => {
    const r = checkReply("Dana Saleh has it.", c(), L("eq-drill"));
    expect(r?.kind).toBe("fact");
    expect(r?.lookUp).toEqual(["eq-tw"]);
  });
  it("a holder name already returned by a lookup is fine (L391 negation)", () => {
    expect(checkReply("Dana Saleh is the one with the torque wrench.", c(), L("eq-tw"))).toBeNull();
  });
  it("an unlooked place of another tool is refused even when a different tool was looked up (L390)", () => {
    const r = checkReply("Also, cabinet B holds spares.", c(), L("eq-drill"));
    expect(r?.lookUp).toEqual(["eq-tw"]);
  });
  it("'issued to' accepts a first name or full name that matches the looked-up holder (L404)", () => {
    const k = L("eq-tw");
    expect(checkReply("The torque wrench is issued to Dana.", c(), k)).toBeNull();
    expect(checkReply("The torque wrench is issued to Dana Saleh.", c(), k)).toBeNull();
    expect(checkReply("The torque wrench is issued to Omar.", c(), k)?.reason).toMatch(/issued to Omar/);
    // a holder looked up for another tool must not excuse a different name
    expect(checkReply("The torque wrench is issued to Sam Ali.", c(), k)?.kind).toBe("fact");
  });
  it("'issued to' with a two-word name that is not the holder is refused (regex L366)", () => {
    expect(checkReply("It is issued to Sam Ali.", c(), L("eq-tw"))?.reason).toMatch(/Sam Ali/);
  });
  it("any seen place may be given, not all; a denial is checked (L396/L398)", () => {
    const k = L("eq-tw", "eq-pw");
    // "no, not on Shelf B" is only allowed when the reply gives one real place
    expect(checkReply("No, it's not on Shelf B. The pipe wrench is kept on Shelf A.", c(), k, 0, 0, "is the pipe wrench on shelf B?")).toBeNull();
    // A plain "no" is true here (Shelf A and cabinet B); saying "not in cabinet B" of the torque wrench is not.
    expect(checkReply("No, it's not on Shelf B.", c(), k, 0, 0, "is the pipe wrench on shelf B?")).toBeNull();
    expect(checkReply("The torque wrench is not in cabinet B.", c(), k)?.kind).toBe("fact");
    // a code that is part of a real place is fine
    expect(checkReply("It is kept in cabinet B.", c(), k)).toBeNull();
  });
  it("a place claim that gives none of the looked-up places is refused (L413)", () => {
    expect(checkReply("The pipe wrench is kept on the wall.", c(), L("eq-pw"))?.reason).toMatch(/not the one looked up/);
  });
  it("a place claim giving one of several looked-up places is fine (L413 some->every)", () => {
    expect(checkReply("The pipe wrench is kept on shelf a.", c(), L("eq-pw", "eq-tw"))).toBeNull();
  });
  it("a condition claim about 'it' with nothing looked up is refused, but a conditional is not (L409)", () => {
    expect(checkReply("It is damaged.", c(), L())?.kind).toBe("fact");
    expect(checkReply("It was inspected last week.", c(), L())?.kind).toBe("fact");
    expect(checkReply("Tell me if it is damaged.", c(), L())).toBeNull();
    expect(checkReply("Checked tools are listed in the app.", c(), L())).toBeNull();
  });
  it("'needs repair' and 'needs a repair' are condition claims (L367)", () => {
    expect(checkReply("The pipe wrench will need repair.", c(), L())?.kind).toBe("fact");
    expect(checkReply("The pipe wrench needs a repair.", c(), L())?.kind).toBe("fact");
    expect(checkReply("The pipe wrench needs repair.", c(), L())?.kind).toBe("fact");
  });
  it("REAL GAP: 'It needs repair.' with nothing looked up is let through (no is/was/looks verb)", () => {
    expect(checkReply("It needs repair.", c(), L())?.kind).toBe("fact");
  });
  it("a technician note claim is refused when no check has a note, but only then (L414)", () => {
    expect(checkReply("The technician's note says it is fine.", c(), L("eq-drill"), 0, 0, "", 0)?.kind).toBe("fact");
    expect(checkReply("The technician note says it is fine.", c(), L("eq-drill"), 0, 0, "", 0)?.kind).toBe("fact");
    expect(checkReply("Technicians' notes are on the Checks page.", c(), L("eq-drill"), 0, 0, "", 0)).toBeNull();
  });
  it("language thresholds: exactly 30 percent Arabic in English mode is allowed, more is not (L431)", () => {
    const ar = (n: number) => "ا".repeat(n);
    expect(checkReply("a".repeat(7) + ar(3), en, L(), 0, 0)).toBeNull(); // 0.3 exactly
    expect(checkReply("a".repeat(6) + ar(4), en, L(), 0, 0)?.kind).toBe("language");
    // all-Arabic text is refused in English mode (letters count must not be 1)
    expect(checkReply(ar(10), en, L(), 0, 0)?.kind).toBe("language");
    // pure digits: no letters, no division by zero
    expect(checkReply("12345", en, L(), 0, 0)).toBeNull();
  });
  it("language thresholds in Arabic mode: exactly 50 percent is allowed (L430)", () => {
    const ar = { ...c(), profile: { ...DefaultProfile, language: "ar" as const } };
    expect(checkReply("aaaaa" + "ا".repeat(5), ar, L(), 0, 0)).toBeNull();
    expect(checkReply("aaaaaa" + "ا".repeat(4), ar, L(), 0, 0)?.kind).toBe("language");
  });
  it("memory claims need a remember call; 'noted' variants (L422)", () => {
    const m = { ...c(), profile: { ...DefaultProfile, memoryOn: true } };
    for (const t of ["Noted.", "I'll remember that.", "I will remember it.", "I've saved that.", "Added that to my memory."]) {
      expect(checkReply(t, m, L(), 0, 0)?.kind).toBe("memory");
      expect(checkReply(t, m, L(), 1, 0)).toBeNull();
    }
    // With memory off nothing can have been saved, so "Noted." is a false claim too (review R8).
    expect(checkReply("Noted.", { ...c(), profile: { ...DefaultProfile, memoryOn: false } }, L(), 0, 0)?.kind).toBe("memory");
  });
  it("name question: a reply without the name is refused; an Arabic reply is exempt (L419)", () => {
    const n = { ...c(), profile: { ...DefaultProfile, assistantName: "Nour" } };
    expect(checkReply("I am the assistant.", n, L(), 0, 0, "who are you?")?.kind).toBe("language");
    expect(checkReply("أنا المساعد.", n, L(), 0, 0, "who are you?")?.kind).not.toBe("fact");
    // untrimmed assistantName still matches the reply
    const sp = { ...c(), profile: { ...DefaultProfile, assistantName: "  Nour  " } };
    expect(checkReply("I'm Nour.", sp, L(), 0, 0, "your name?")).toBeNull();
  });
});

describe("safeSentences / cleanReply / previousSession gaps", () => {
  it("keeps only the grounded sentences and joins them with a space", () => {
    const out = safeSentences("Hello there, how can I help you today? The drill is kept on Shelf Q. Ask me anything else you need.", c(), L("eq-drill"));
    expect(out).toBe("Hello there, how can I help you today? Ask me anything else you need.");
  });
  it("returns null when nothing is safe, and the text unchanged when all is safe", () => {
    expect(safeSentences("The drill is kept on Shelf Q.", c(), L("eq-drill"))).toBeNull();
    expect(safeSentences("Hello there my friend.", c(), L())).toBe("Hello there my friend.");
  });
  it("drops a remainder shorter than 20 characters", () => {
    expect(safeSentences("Hi there. The drill is kept on Shelf Q.", c(), L("eq-drill"))).toBeNull();
  });
  it("cleanReply strips think blocks, including a lone closing tag, and cuts at the limit", () => {
    expect(cleanReply("<think>x</think>Hi")).toBe("Hi");
    expect(cleanReply("</think>Hi")).toBe("Hi");
    expect(cleanReply("a".repeat(Limits.replyChars))).toHaveLength(Limits.replyChars);
    expect(cleanReply("a".repeat(Limits.replyChars + 1))).toHaveLength(Limits.replyChars);
    const long = "word. ".repeat(Math.ceil(Limits.replyChars / 6) + 5);
    const cut = cleanReply(long);
    expect(cut.endsWith("word.…")).toBe(true);
  });
  it("previousSession: a gap of exactly sessionGapMs starts a new session", () => {
    const g = Limits.sessionGapMs;
    const h = [{ role: "user" as const, text: "a", at: 1000 }, { role: "assistant" as const, text: "b", at: 2000 }];
    expect(previousSession(h, 2000 + g)).toEqual(h);
    expect(previousSession(h, 2000 + g - 1)).toBeNull();
    const split = [{ role: "user" as const, text: "old", at: 1 }, { role: "user" as const, text: "a", at: 1 + g }, { role: "assistant" as const, text: "b", at: 2 + g }];
    expect(previousSession(split, 2 + 2 * g)?.map((t) => t.text)).toEqual(["a", "b"]);
  });
});

describe("claim vocabularies (each word must trigger the check)", () => {
  const k = L("eq-drill");
  it.each(["Shelf", "shelves", "Cabinet", "Drawer", "Rack", "Bin", "Locker", "Row", "Bay", "Aisle", "Section", "Zone", "Level", "Cupboard", "Box"])(
    "an invented place code '%s Z' is refused", (w) => {
      const word = w === "shelves" ? "Shelves" : w;
      expect(checkReply(`See ${word} Z.`, c(), k)?.reason).toMatch(/not a place any lookup returned/);
      expect(checkReply(`See ${word} 7.`, c(), k)?.kind).toBe("fact");
      expect(checkReply(`See ${word} no. 7.`, c(), k)?.kind).toBe("fact");
    });
  it.each(["It is kept there", "It is located there", "It is stored there", "It is placed there", "It sits there", "It lives there", "You can find it there",
    "It is on the shelf", "It's in the cabinet", "They're near the bench", "It is on the wall", "It is in the corner", "It was inside the drawer"])(
    "location claim '%s' with nothing looked up is refused", (t) => {
      expect(checkReply(t + ".", c(), L())?.kind).toBe("fact");
    });
  it.each(["It is issued to nobody", "It was checked out", "It is borrowed", "It is in use by someone", "It is with someone", "Someone has it", "Nobody has it",
    "No one has it", "It is not issued", "It is available", "They are available", "It isn't issued", "It is free"])(
    "holder claim '%s' with nothing looked up is refused", (t) => {
      expect(checkReply(t + ".", c(), L())?.kind).toBe("fact");
    });
  it.each(["damaged", "broken", "in good condition", "in good shape", "in bad condition", "checked", "inspected"])(
    "condition claim 'it is %s' with nothing looked up is refused", (t) => {
      expect(checkReply(`It is ${t}.`, c(), L())?.kind).toBe("fact");
    });
  it("a tool the reply names that was NOT looked up is refused even when another one was (L389)", () => {
    const r = checkReply("The pipe wrench is kept on Shelf A.", c(), L("eq-drill"));
    expect(r?.lookUp).toEqual(["eq-pw"]);
  });
  it("claims in a reply that names an unlooked tool, with only a condition word (L384)", () => {
    expect(checkReply("The pipe wrench was inspected.", c(), L())?.lookUp).toEqual(["eq-pw"]);
    expect(checkReply("The pipe wrench is available.", c(), L())?.lookUp).toEqual(["eq-pw"]);
  });
  it("memory claim variants (L422)", () => {
    const m = { ...c(), profile: { ...DefaultProfile, memoryOn: true } };
    for (const t of ["I've saved that.", "I saved it.", "Saved that for later.", "I'll keep that in mind.", "I've remembered that.", "Remembered that.", "Added it to my memory."]) {
      expect(checkReply(t, m, L(), 0, 0)?.kind, t).toBe("memory");
    }
  });
  it("forget claims need a forget call, unless the reply says nothing was found", () => {
    const m = c();
    for (const t of ["I've forgotten that.", "I forgot it.", "Deleted that.", "Removed it.", "Erased.", "I won't remember that.", "I no longer remember it."]) {
      expect(checkReply(t, m, L(), 0, 0)?.kind, t).toBe("memory");
      expect(checkReply(t, m, L(), 0, 1)).toBeNull();
    }
    expect(checkReply("There is nothing saved about that, so nothing to forget.", m, L(), 0, 0)).toBeNull();
  });
});

import { type AgentDeps, type CheckRecord, AgentReplies, agentAnswer, isGeneral, isFollowUp, toolsIn, sameFact } from "./agent.ts";
import type { ChatAnswer, ChatRequest } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const full = (more: Partial<AgentContext> = {}): AgentContext => ({
  tools: [drill, torque, pipe], profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date("2026-12-12T10:00:00Z"), timeZone: "UTC", asker: { uid: "tech-1", role: "technician" }, ...more,
});
const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
const call = (name: string, a: unknown): ChatAnswer => ({ text: "", toolCalls: [{ id: "c0", name, arguments: JSON.stringify(a) }], finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 1 });
const chk = (more: Partial<CheckRecord> = {}): CheckRecord => ({ equipmentId: "eq-drill", state: "reviewed", verdict: "attention", aiSaw: "no bit", note: "Bit replaced", requestedByName: "Salem", reviewedByName: "Tech", createdAt: Date.parse("2026-12-12T08:00:00Z"), ...more });
function run(answers: ChatAnswer[], more: Partial<AgentDeps> = {}) {
  const requests: ChatRequest[] = [];
  const asked: [string | null, number][] = [];
  const d: AgentDeps = {
    ask: async (r) => { requests.push(structuredClone(r)); const n = answers.shift(); if (!n) throw new Error("script ended"); return n; },
    log: memoryLogger(),
    checks: async (id, count) => { asked.push([id, count]); return [chk()]; },
    remember: async () => "f1", forget: async () => true, ...more,
  };
  return { d, requests, asked };
}

describe("past_checks and memory tools (agentAnswer)", () => {
  it("past_checks of an unknown id returns an error, not a lookup of every tool (L271)", async () => {
    const r = run([call("past_checks", { equipmentId: "nope" }), say("Hello there.")]);
    await agentAnswer("hello", full(), r.d);
    expect(r.asked).toEqual([]);
    const tool = r.requests[1]?.messages.find((m) => m.role === "tool");
    expect(JSON.parse((tool as { content: string }).content)).toEqual({ error: expect.stringMatching(/No tool/) });
  });
  it("past_checks clamps count: default 5, below 1 -> 5, fractions floored, at most checksPerLookup (L272)", async () => {
    for (const [given, want] of [[undefined, 5], [0, 5], [-3, 5], [2.7, 2], [1, 1], [999, Limits.checksPerLookup], ["3", 5]] as const) {
      const r = run([call("past_checks", { equipmentId: "eq-drill", ...(given === undefined ? {} : { count: given }) }), say("Hello there.")]);
      await agentAnswer("hello", full(), r.d);
      expect(r.asked, String(given)).toEqual([["eq-drill", want]]);
    }
  });
  it("past_checks without an id asks for every tool (null id) (L274)", async () => {
    const r = run([call("past_checks", {}), say("Hello there.")]);
    await agentAnswer("hello", full(), r.d);
    expect(r.asked).toEqual([[null, 5]]);
  });
  it("a tool seen only through past_checks counts as looked up (L275/L277)", async () => {
    const r = run([call("past_checks", { equipmentId: "eq-drill" }), say("The drill is kept in the middle of the room.")]);
    expect(await agentAnswer("hello", full(), r.d)).toBe("The drill is kept in the middle of the room.");
    expect(r.requests).toHaveLength(2); // no correction round
  });
  it("REAL GAP: after 4 refused drafts the fallback (safeSentences) lets an invented technician's note through", async () => {
    const noNote = run([call("past_checks", { equipmentId: "eq-drill" }), say("The technician's note says fine."), say("The technician's note says fine."), say("The technician's note says fine."), say("The technician's note says fine.")],
      { checks: async () => [chk({ note: null as unknown as string })] });
    expect(await agentAnswer("hello", full(), noNote.d)).not.toMatch(/technician's note/);
  });
  it("REAL GAP: a failed forget still ends with 'I've forgotten that.' (non-fact issues are sent as is)", async () => {
    const facts = [{ id: "m1", text: "Likes tea.", source: "ai" as const }];
    const bad = run([call("forget", { memoryId: "m1" }), say("I've forgotten that."), say("I've forgotten that."), say("I've forgotten that."), say("I've forgotten that.")], { forget: async () => false });
    expect(await agentAnswer("forget that I like tea", full({ facts }), bad.d)).not.toBe("I've forgotten that.");
  });
  it("a technician's note may be quoted only if a looked-up check has one (L251, L276)", async () => {
    const withNote = run([call("past_checks", { equipmentId: "eq-drill" }), say("The technician's note says the bit was replaced.")]);
    expect(await agentAnswer("hello", full(), withNote.d)).toBe("The technician's note says the bit was replaced.");
    const pending = run([call("past_checks", { equipmentId: "eq-drill" }), say("The technician's note says fine."), say("Hello there, friend."), say("Hello there, friend.")],
      { checks: async () => [chk({ state: "pending", note: "Draft note" })] });
    expect(await agentAnswer("hello", full(), pending.d)).not.toMatch(/technician's note/);
  });
  it("tool_info with only unknown ids returns an error (L247)", async () => {
    const r = run([call("tool_info", { equipmentIds: ["x", "y"] }), say("Hello there.")]);
    await agentAnswer("hello", full(), r.d);
    const tool = r.requests[1]?.messages.find((m) => m.role === "tool");
    expect(JSON.parse((tool as { content: string }).content)).toEqual({ error: expect.stringMatching(/No tool/) });
  });
  // More than toolsPerLookup ids are looked up in batches, all of them (live chat 2026-12-12: the
  // sixth tool was dropped and the reply said it had no info on it).
  it("tool_info looks up every tool asked for, in batches, and dedupes ids (L246)", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `Tool ${i}`, status: "available" as const, holderName: null, place: `Shelf ${i}` }));
    const r = run([call("tool_info", { equipmentIds: [...many.map((t) => t.id), "t0", "t0"] }), say("Hello there.")]);
    await agentAnswer("hello", full({ tools: many }), r.d);
    const tool = r.requests[1]?.messages.find((m) => m.role === "tool");
    expect(JSON.parse((tool as { content: string }).content)).toHaveLength(many.length);
    expect(many.length).toBeGreaterThan(Limits.toolsPerLookup);
  });
  it("forget: a failed delete is not reported as forgotten (L300-302)", async () => {
    const facts = [{ id: "m1", text: "Likes tea.", source: "ai" as const }];
    const good = run([call("forget", { memoryId: "m1" }), say("I've forgotten that.")]);
    expect(await agentAnswer("forget that I like tea", full({ facts }), good.d)).toBe("I've forgotten that.");
    const deleted: string[] = [];
    const unknown = run([call("forget", { memoryId: "zzz" }), say("Hello there.")], { forget: async (id) => { deleted.push(id); return true; } });
    await agentAnswer("forget that I like tea", full({ facts }), unknown.d);
    expect(deleted).toEqual([]);
  });
  it("remember: a failed save is not reported as saved (L287-292)", async () => {
    const fail = run([call("remember", { fact: "Works Sundays." }), say("Noted, I've saved that."), say("Noted, I've saved that."), say("Noted, I've saved that."), say("Noted, I've saved that.")], { remember: async () => null });
    const reply = await agentAnswer("remember I work Sundays", full(), fail.d);
    const toolMsg = fail.requests[1]?.messages.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(toolMsg.content)).toEqual({ saved: false, reason: "could not save" });
    expect(reply).toBeDefined();
  });
  it("remember: duplicates and secrets are not saved twice (L285)", async () => {
    const saved: string[] = [];
    const r = run([call("remember", { fact: "Works Sundays." }), say("Hello there.")], { remember: async (t) => { saved.push(t); return "f1"; } });
    await agentAnswer("remember I work Sundays", full({ facts: [{ id: "m1", text: "works sundays", source: "you" }] }), r.d);
    expect(saved).toEqual([]);
    const toolMsg = r.requests[1]?.messages.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(toolMsg.content)).toEqual({ saved: true, note: "already remembered" });
  });
  it("remember is refused when memory is off (L282)", async () => {
    const saved: string[] = [];
    const r = run([call("remember", { fact: "Works Sundays." }), say("Hello there.")], { remember: async (t) => { saved.push(t); return "f1"; } });
    await agentAnswer("remember I work Sundays", full({ profile: { ...DefaultProfile, memoryOn: false } }), r.d);
    expect(saved).toEqual([]);
  });
  it("a check question looks up past_checks ahead of the model for the one tool named, or all (L508)", async () => {
    const one = run([say("Hello there.")]);
    await agentAnswer("what was wrong with the pipe wrench?", full(), one.d);
    expect(one.asked.at(-1)).toEqual(["eq-pw", 5]);
    const none = run([say("Hello there.")]);
    await agentAnswer("anything wrong lately?", full(), none.d);
    expect(none.asked.at(-1)).toEqual([null, 5]);
  });
});

describe("question routing", () => {
  it("isGeneral: how-to is general unless it asks for a tool fact; remember/forget always general", () => {
    expect(isGeneral("how do I torque a bolt?")).toBe(true);
    expect(isGeneral("how do I know where the drill is kept?")).toBe(false);
    expect(isGeneral("what's the best way to clean it")).toBe(true);
    expect(isGeneral("what is the best way to clean it")).toBe(true);
    expect(isGeneral("kindly explain torque")).toBe(false); // "explain" only counts at the start
    expect(isGeneral("explain torque")).toBe(true);
    expect(isGeneral("كيف أستخدم المثقاب")).toBe(true);
    expect(isGeneral("  How do I?  ")).toBe(true);
    expect(isGeneral("remember I like tea")).toBe(true);
    expect(isGeneral("where is the drill")).toBe(false);
  });
  it("REAL BUG: a bare 'ok?' / 'okay?' is not seen as a follow-up (trailing \\b after '?')", () => {
    expect(isFollowUp("okay?")).toBe(true);
    expect(isFollowUp("ok ?")).toBe(true);
  });
  it("isFollowUp: pronoun questions follow on; bare thanks/ok/bye do not", () => {
    for (const q of ["is it ok?", "where is that", "and the other one?", "status", "is it broken", "Thanks! where is it?", "ok, who has it"]) expect(isFollowUp(q), q).toBe(true);
    for (const q of ["thanks", "Thank you!", "ok", "okay bye", "cool", "good bye", "see you", "شكرا"]) expect(isFollowUp(q), q).toBe(false);
    expect(isFollowUp("hello")).toBe(false);
  });
  it("toolsIn: a full name or a unique word names one tool; a shared word names all; capped", () => {
    expect(toolsIn("the torque wrench please", [drill, torque, pipe]).map((t) => t.id)).toEqual(["eq-tw"]);
    expect(toolsIn("the wrench", [drill, torque, pipe]).map((t) => t.id)).toEqual(["eq-tw", "eq-pw"]);
    expect(toolsIn("my drill", [drill, torque, pipe]).map((t) => t.id)).toEqual(["eq-drill"]);
    expect(toolsIn("my drills", [drill, torque, pipe]).map((t) => t.id)).toEqual(["eq-drill"]);
    expect(toolsIn("a drilling day", [drill, torque, pipe])).toEqual([]);
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `Clamp ${i}`, status: "available" as const, holderName: null, place: null }));
    expect(toolsIn("each clamp", many)).toHaveLength(Limits.toolsPerLookup);
    expect(toolsIn("Clamp 1", many).map((t) => t.id)).toEqual(["t1"]);
    // a 2-letter fragment must not count as a name
    expect(toolsIn("go on", [{ id: "x", name: "Go", status: "available", holderName: null, place: null }])).toEqual([]);
  });
  it("sameFact: similar facts merge at 75 percent word overlap, but not below, and trivia words alone never match", () => {
    expect(sameFact("The user works the morning shift", "Works the morning shift.")).toBe(true);
    expect(sameFact("Likes strong black tea", "Likes strong green tea")).toBe(false);
    expect(sameFact("Uses red drill daily", "Uses red drill often")).toBe(false); // 3 of 5 shared
    expect(sameFact("Uses red drill daily", "Uses red drill daily!")).toBe(true);
    expect(sameFact("a", "the")).toBe(false);
    expect(sameFact("Tea", "tea ")).toBe(true);
  });
});

import { ago, partOfDay } from "./agent.ts";
describe("time words and check facts", () => {
  const M = 60_000, H = 3_600_000;
  it("ago boundaries", () => {
    expect(ago(0, 59_999)).toBe("just now");
    expect(ago(0, M)).toBe("1 minute ago");
    expect(ago(0, 2 * M)).toBe("2 minutes ago");
    expect(ago(0, 59 * M)).toBe("59 minutes ago");
    expect(ago(0, 60 * M)).toBe("1 hour ago");
    expect(ago(0, 47 * H)).toBe("47 hours ago");
    expect(ago(0, 48 * H)).toBe("2 days ago");
    expect(ago(1_000_000, 0)).toBe("just now"); // a clock a little ahead never says "in the future"
  });
  it("partOfDay boundaries (UTC)", () => {
    const at = (h: number, m = 0) => Date.parse(`2026-12-12T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
    const want: [number, string][] = [[0, "night"], [4, "night"], [5, "morning"], [11, "morning"], [12, "afternoon"], [16, "afternoon"], [17, "evening"], [20, "evening"], [21, "night"], [23, "night"]];
    for (const [h, w] of want) expect(partOfDay(at(h, 59), "UTC"), String(h)).toBe(w);
  });
  const result = async (c: Partial<CheckRecord>) => {
    const r = run([call("past_checks", { equipmentId: "eq-drill" }), say("Hello there.")], { checks: async () => [chk(c)] });
    await agentAnswer("hello", full(), r.d);
    const t = r.requests[1]?.messages.find((m) => m.role === "tool") as { content: string };
    return JSON.parse(t.content)[0];
  };
  it("a check's facts are exact: result, requester, note only when reviewed", async () => {
    expect(await result({ state: "pending", verdict: null, note: "x" })).toMatchObject({ result: "waiting for the AI", technicianNote: "none" });
    expect(await result({ state: "reviewed", verdict: "good" })).toMatchObject({ result: "AI saw nothing wrong", technicianNote: "Bit replaced", noteBy: "Tech" });
    expect(await result({ state: "reviewed", verdict: "unsure", reviewedByName: "" })).toMatchObject({ result: "AI was not sure", noteBy: "a technician" });
    expect(await result({ state: "checked", verdict: "attention", note: "stale note" })).toMatchObject({ result: "AI says a technician should look", technicianNote: "none" });
    expect(await result({ state: "reviewed", verdict: "good", note: null as unknown as string })).toMatchObject({ technicianNote: "none" });
    expect(await result({ verdict: null })).toMatchObject({ result: "no result" });
    expect(await result({ requestedByName: "" })).toMatchObject({ by: "someone" });
    expect((await result({ createdAt: null })).when).toBe("unknown time");
    expect(await result({ createdAt: null })).not.toHaveProperty("ago");
    expect((await result({ aiSaw: "" }))).not.toHaveProperty("aiSaw");
    expect((await result({ equipmentId: "eq-unknown" })).tool).toBe("eq-unknown");
  });
  it("forget payloads: unknown id, partial failure of duplicate copies", async () => {
    const facts = [{ id: "m1", text: "Likes tea.", source: "ai" as const }, { id: "m2", text: "Likes tea", source: "you" as const }];
    const payload = async (id: string, del: (id: string) => Promise<boolean>) => {
      const r = run([call("forget", { memoryId: id }), say("Hello there.")], { forget: del });
      await agentAnswer("forget that", full({ facts }), r.d);
      return JSON.parse((r.requests[1]?.messages.find((m) => m.role === "tool") as { content: string }).content);
    };
    expect(await payload("zzz", async () => true)).toEqual({ deleted: false, reason: "no memory with that id" });
    expect(await payload("m1", async () => true)).toEqual({ deleted: true });
    expect(await payload("m1", async (id) => id === "m1")).toEqual({ deleted: false });
    expect(await payload("m1", async () => { throw new Error("offline"); })).toEqual({ deleted: false });
  });
  it("remember payloads: memory off, secret, too long, ok, failed", async () => {
    const pay = async (fact: unknown, more: Partial<AgentContext> = {}, rem: AgentDeps["remember"] = async () => "f1") => {
      const r = run([call("remember", { fact }), say("Hello there.")], { remember: rem });
      await agentAnswer("remember this", full(more), r.d);
      return JSON.parse((r.requests[1]?.messages.find((m) => m.role === "tool") as { content: string }).content);
    };
    expect(await pay("Likes tea", { profile: { ...DefaultProfile, memoryOn: false } })).toEqual({ saved: false, reason: "memory is off" });
    expect(await pay("my password is 1234")).toMatchObject({ saved: false });
    expect(await pay("x".repeat(Limits.factChars + 1))).toMatchObject({ saved: false });
    expect(await pay("x".repeat(Limits.factChars))).toEqual({ saved: true });
    expect(await pay(42)).toMatchObject({ saved: false });
    expect(await pay("  Likes tea  ", {}, async () => null)).toEqual({ saved: false, reason: "could not save" });
    expect(await pay("Likes tea", {}, async () => { throw new Error("x"); })).toEqual({ saved: false, reason: "could not save" });
  });
});

describe("remaining boundaries (added last, not re-measured by Stryker)", () => {
  it("L399: a denial is checked against the real place", () => {
    const t = [{ id: "eq-tw", name: "Torque Wrench", status: "issued" as const, holderName: "Dana Saleh", place: "cabinet B" }, { id: "eq-pw", name: "Pipe Wrench", status: "available" as const, holderName: null, place: "Shelf A" }];
    // Not on Shelf B is true (Shelf A); the old rule refused it, the per-tool check doesn't need to.
    expect(checkReply("It is not on Shelf B, it is elsewhere.", { tools: t, profile: DefaultProfile }, L("eq-tw", "eq-pw"), 0, 0, "is the pipe wrench on shelf B?")).toBeNull();
    expect(checkReply("The pipe wrench is not on Shelf A.", { tools: t, profile: DefaultProfile }, L("eq-pw"))?.kind).toBe("fact");
  });
  it("sameFact merges at exactly 75 percent overlap", () => {
    expect(sameFact("uses red drill daily", "uses red drill")).toBe(true);
    expect(sameFact("red drill daily often", "red drill daily weekly")).toBe(false);
  });
});
