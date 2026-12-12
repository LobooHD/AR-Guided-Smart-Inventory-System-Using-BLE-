import { describe, expect, it } from "vitest";
import {
  type AgentContext, type AgentDeps, AgentReplies, type CheckRecord, DefaultProfile, Limits, agentAnswer, canRemember, checkReply, cleanReply,
  functionsFor, groundingProblem, previousSession, sameFact, summarizeSession, systemPrompt, toolsIn,
} from "./agent.ts";
import { Replies, type ToolRecord, type Turn } from "./answer.ts";
import type { ChatAnswer, ChatRequest, Message } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const torque: ToolRecord = { id: "eq-tw", name: "Torque Wrench", status: "issued", holderName: "Dana Saleh", place: "cabinet B" };
const pipe: ToolRecord = { id: "eq-pw", name: "Pipe Wrench", status: "available", holderName: null, place: null };
const tools = [drill, torque, pipe];

const ctx = (more: Partial<AgentContext> = {}): AgentContext => ({
  tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date("2026-12-12T10:00:00Z"), timeZone: "Asia/Riyadh",
  // A technician asks, so past checks come with names and notes (an employee gets only their own).
  asker: { uid: "tech-1", role: "technician" }, ...more,
});
const text = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 5 });
const calls = (...c: [string, unknown][]): ChatAnswer => ({
  text: "", toolCalls: c.map(([name, a], i) => ({ id: `c${i}`, name, arguments: JSON.stringify(a) })), finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 5,
});
const check = (more: Partial<CheckRecord> = {}): CheckRecord => ({
  equipmentId: "eq-drill", state: "reviewed", verdict: "attention", aiSaw: "no bit in the chuck", note: "Bit replaced", requestedByName: "Salem", reviewedByName: "Field Technician",
  createdAt: Date.parse("2026-12-12T08:00:00Z"), ...more,
});

/** A scripted model: answers in order, and records every request. */
function model(...answers: (ChatAnswer | Error)[]) {
  const requests: ChatRequest[] = [];
  const ask = async (r: ChatRequest) => {
    requests.push(structuredClone(r));
    const next = answers.shift();
    if (!next) throw new Error("no more answers scripted");
    if (next instanceof Error) throw next;
    return next;
  };
  return { ask, requests };
}

function deps(ask: AgentDeps["ask"], more: Partial<AgentDeps> = {}) {
  const remembered: string[] = [];
  const forgotten: string[] = [];
  const steps: string[] = [];
  const log = memoryLogger();
  const d: AgentDeps = {
    ask, log,
    checks: async (id, count) => [check({ equipmentId: id ?? "eq-drill" })].slice(0, count),
    remember: async (t) => { remembered.push(t); return `f${remembered.length}`; },
    forget: async (id) => { forgotten.push(id); return true; },
    activity: (s) => steps.push(s),
    ...more,
  };
  return { d, remembered, forgotten, steps, log };
}

describe("systemPrompt", () => {
  it("carries the person's settings, memories, earlier conversations and the tool list", () => {
    const prompt = systemPrompt(ctx({
      profile: { ...DefaultProfile, callMe: "Salem", assistantName: "Rafiq", style: "brief", length: "short", language: "ar", about: "I run the HoD's workshop." },
      facts: [{ id: "f1", text: "Checks the drill every Sunday.", source: "ai" }],
      episodes: [{ id: "s-1", summary: "The user asked where the drill is.", at: Date.parse("2026-12-11T09:00:00Z") }],
    }));
    expect(prompt).toContain("Your name is Rafiq.");
    expect(prompt.startsWith("You are the assistant of a university workshop")).toBe(true);
    expect(prompt).toContain("Now: Sat, 12 Dec 2026, 13:00, afternoon (Asia/Riyadh)");
    expect(prompt).toContain("Their name: Salem");
    expect(prompt).toContain("Always reply in Arabic");
    expect(prompt).toContain("one or two sentences");
    expect(prompt).toContain("I run the HoD's workshop.");
    expect(prompt).toContain("f1: Checks the drill every Sunday.");
    expect(prompt).toContain("Fri, 11 Dec 2026, 12:00: The user asked where the drill is.");
    expect(prompt).toContain("eq-drill: Portable Power Drill\neq-tw: Torque Wrench");
  });
  it("gives no place, holder or condition: those come only from a function", () => {
    expect(systemPrompt(ctx())).not.toMatch(/middle of the room|cabinet B|Dana/);
  });
  it("says memory is off when it is", () => {
    expect(systemPrompt(ctx({ profile: { ...DefaultProfile, memoryOn: false } }))).toContain("Memory is off");
  });
});

describe("functionsFor", () => {
  const names = (c: AgentContext) => functionsFor(c).map((f) => (f as { function: { name: string } }).function.name);
  it("offers lookups and remember; forget only when there is something to forget", () => {
    expect(names(ctx())).toEqual(["tool_info", "past_checks", "inventory", "people", "overview", "remember"]);
    expect(names(ctx({ facts: [{ id: "f1", text: "x", source: "ai" }] }))).toEqual(["tool_info", "past_checks", "inventory", "people", "overview", "remember", "forget"]);
  });
  it("offers no remember when memory is off", () => {
    expect(names(ctx({ profile: { ...DefaultProfile, memoryOn: false } }))).toEqual(["tool_info", "past_checks", "inventory", "people", "overview"]);
  });
  it("closes tool ids to the inventory", () => {
    expect(JSON.stringify(functionsFor(ctx()))).toContain('"enum":["eq-drill","eq-tw","eq-pw"]');
  });
});

describe("agentAnswer", () => {
  it("looks a tool up, then answers in its own words from the result", async () => {
    const m = model(calls(["tool_info", { equipmentIds: ["eq-drill"] }]), text("Your drill is kept in the middle of the room, and its last check found no bit, which the technician fixed."));
    const { d, steps } = deps(m.ask);
    const reply = await agentAnswer("where's the thing I use for holes, and is it ok?", ctx(), d);
    expect(reply).toBe("Your drill is kept in the middle of the room, and its last check found no bit, which the technician fixed.");
    const second = m.requests[1]?.messages ?? [];
    const result = second.find((x): x is Extract<Message, { role: "tool" }> => x.role === "tool");
    expect(result?.tool_call_id).toBe("c0");
    expect(JSON.parse(result?.content ?? "")).toEqual([
      expect.objectContaining({ id: "eq-drill", keptAt: "middle of the room", status: "available, nobody has it", condition: "good", latestCheck: expect.objectContaining({ aiSaw: "no bit in the chuck", technicianNote: "Bit replaced" }) }),
    ]);
    expect(steps).toEqual(["Thinking", "Looking up the Portable Power Drill"]);
  });

  it("tells the holder and a tool with no place exactly as the record says", async () => {
    const m = model(calls(["tool_info", { equipmentIds: ["eq-tw", "eq-pw", "eq-nope"] }]), text("ok"));
    await agentAnswer("q", ctx(), deps(m.ask).d);
    const result = m.requests[1]?.messages.find((x) => x.role === "tool");
    expect(JSON.parse(String(result?.content))).toEqual([
      expect.objectContaining({ id: "eq-tw", keptAt: "cabinet B", status: "issued to Dana Saleh" }),
      expect.objectContaining({ id: "eq-pw", keptAt: "no place set yet", status: "available, nobody has it" }),
    ]);
  });

  it("says a check could not be read rather than never checked", async () => {
    const m = model(calls(["tool_info", { equipmentIds: ["eq-drill"] }]), text("ok"));
    await agentAnswer("q", ctx(), deps(m.ask, { checks: async () => { throw new Error("index missing"); } }).d);
    expect(String(m.requests[1]?.messages.find((x) => x.role === "tool")?.content)).toContain("could not be read right now");
  });

  it("chats freely when no tool fact is involved", async () => {
    const m = model(text("Morning! Want me to check on anything before you start?"));
    expect(await agentAnswer("good morning", ctx(), deps(m.ask).d)).toBe("Morning! Want me to check on anything before you start?");
    expect(m.requests).toHaveLength(1);
  });

  it("looks up a tool the question names before the model says anything", async () => {
    const m = model(text("It's in the middle of the room, and nobody has it."));
    const { d, steps } = deps(m.ask);
    expect(await agentAnswer("where's the drill?", ctx(), d)).toBe("It's in the middle of the room, and nobody has it.");
    const first = m.requests[0]?.messages ?? [];
    expect(first.at(-2)).toEqual(expect.objectContaining({ role: "assistant", tool_calls: [expect.objectContaining({ id: "lookup-first" })] }));
    expect(JSON.parse(String(first.at(-1)?.content))[0]).toEqual(expect.objectContaining({ id: "eq-drill", keptAt: "middle of the room" }));
    expect(steps).toEqual(["Thinking", "Looking up the Portable Power Drill"]);
  });

  it("looks up every tool a shared word could mean, and the tool of a follow-up", async () => {
    const both = model(text("Which one: the torque wrench or the pipe wrench?"));
    await agentAnswer("where's the wrench?", ctx(), deps(both.ask).d);
    expect(JSON.parse(String(both.requests[0]?.messages.at(-1)?.content)).map((t: { id: string }) => t.id)).toEqual(["eq-tw", "eq-pw"]);
    const follow = model(text("It's in good condition; the last check found nothing wrong."));
    const history: Turn[] = [{ role: "user", text: "where is the drill" }, { role: "assistant", text: "In the middle of the room." }];
    await agentAnswer("is it ok?", ctx({ history }), deps(follow.ask).d);
    expect(String(follow.requests[0]?.messages.at(-1)?.content)).toContain("eq-drill");
  });

  it("looks up the tool itself when a reply states facts about one it didn't look up, and asks again", async () => {
    const m = model(text("The drill is kept in cabinet B."), text("It's in the middle of the room."));
    const { d, log } = deps(m.ask);
    expect(await agentAnswer("tell me something", ctx(), d)).toBe("It's in the middle of the room.");
    expect(String(m.requests[1]?.messages.at(-1)?.content)).toContain("middle of the room");
    expect(JSON.stringify(m.requests[1]?.messages)).not.toContain("kept in cabinet B");
    expect(log.lines.filter((l) => l.kind === "agent-reply").map((l) => l.problem)).toEqual(["states facts about Portable Power Drill without looking them up", null]);
  });

  it("falls back to the inventory's own sentences when the reply still isn't grounded", async () => {
    const m = model(text("The drill is on Shelf B, row 2."), text("Shelf B, row 2."), text("It is on Shelf B, row 2."));
    const { d, log } = deps(m.ask);
    expect(await agentAnswer("where's the drill?", ctx(), d)).toBe("The Portable Power Drill is kept here: middle of the room.");
    expect(log.lines.map((l) => l.kind)).toContain("agent-fallback");
  });

  it("says it couldn't check when nothing was looked up and the reply isn't grounded", async () => {
    const m = model(text("It is located on the wall."), text("It is located on the wall."), text("It is located on the wall."));
    expect(await agentAnswer("where is it?", ctx(), deps(m.ask).d)).toBe(AgentReplies.cantCheck);
  });

  it("refuses the wrong facts the real model gave on 2026-12-12", async () => {
    const looked = (ids: string[]) => new Set(ids);
    // #8: not issued, but said to be issued to someone.
    expect(checkReply("The Portable H2S Gas Detector is issued to Employee One.", ctx({ tools: [...tools, { id: "eq-gas", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B" }] }), looked(["eq-gas"]))?.reason).toMatch(/issued to Employee One/);
    // #29, #33: invented shelves, with the tools looked up.
    expect(checkReply("The drill is at Shelf B, row 2.", ctx(), looked(["eq-drill"]))?.reason).toMatch(/Shelf B/);
    expect(checkReply("Your drill is on Shelf B, row 2.", ctx(), looked([]))?.kind).toBe("fact");
  });

  it("sends back a reply that says it saved something it didn't", async () => {
    const m = model(text("Noted!"), calls(["remember", { fact: "Works Sundays." }]), text("Saved, I'll remember that."));
    const { d, remembered } = deps(m.ask);
    expect(await agentAnswer("I work on sundays", ctx(), d)).toBe("Saved, I'll remember that.");
    expect(remembered).toEqual(["Works Sundays."]);
  });

  it("asks again in Arabic when the person chose Arabic, and sends it anyway if it still isn't", async () => {
    const ar = { ...DefaultProfile, language: "ar" as const };
    const m = model(text("Hello there!"), text("أهلاً! كيف أساعدك؟"));
    expect(await agentAnswer("hi", ctx({ profile: ar }), deps(m.ask).d)).toBe("أهلاً! كيف أساعدك؟");
    expect(String(m.requests[1]?.messages.at(-1)?.content)).toContain("Arabic");
    const stubborn = model(text("Hello!"), text("Hello!"), text("Hello!"));
    expect(await agentAnswer("hi", ctx({ profile: ar }), deps(stubborn.ask).d)).toBe("Hello!");
  });

  it("does not save the same fact twice in one turn", async () => {
    const m = model(calls(["remember", { fact: "Works Sundays." }], ["remember", { fact: "works sundays" }]), text("Got it."));
    const { d, remembered } = deps(m.ask);
    await agentAnswer("remember I work sundays", ctx(), d);
    expect(remembered).toEqual(["Works Sundays."]);
  });

  it("saves what the person asks it to remember", async () => {
    const m = model(calls(["remember", { fact: "Salem checks the drill every Sunday." }]), text("Got it, I'll remember that."));
    const { d, remembered, steps } = deps(m.ask);
    expect(await agentAnswer("remember that I check the drill every sunday", ctx(), d)).toBe("Got it, I'll remember that.");
    expect(remembered).toEqual(["Salem checks the drill every Sunday."]);
    expect(steps).toContain("Saving that to memory");
  });

  it("never saves a secret, a duplicate, or anything when memory is off", async () => {
    for (const [fact, c] of [
      ["My password is hunter2", ctx()],
      ["Checks the drill on Sundays.", ctx({ facts: [{ id: "f1", text: "checks the drill on sundays.", source: "ai" }] })],
      ["Likes short answers.", ctx({ profile: { ...DefaultProfile, memoryOn: false } })],
    ] as const) {
      const m = model(calls(["remember", { fact }]), text("ok"));
      const { d, remembered } = deps(m.ask);
      await agentAnswer("q", c, d);
      expect(remembered).toEqual([]);
    }
  });

  it("forgets a memory by its id only", async () => {
    const m = model(calls(["forget", { memoryId: "f1" }], ["forget", { memoryId: "f9" }]), text("Done, forgotten."));
    const { d, forgotten } = deps(m.ask);
    await agentAnswer("forget that", ctx({ facts: [{ id: "f1", text: "x", source: "ai" }] }), d);
    expect(forgotten).toEqual(["f1"]);
  });

  it("answers an unknown function with an error instead of failing", async () => {
    const m = model(calls(["issue_tool", { equipmentId: "eq-drill" }]), text("I can't issue tools, but you can in the app."));
    expect(await agentAnswer("issue me the drill", ctx(), deps(m.ask).d)).toBe("I can't issue tools, but you can in the app.");
    expect(String(m.requests[1]?.messages.at(-1)?.content)).toContain('There is no function \\"issue_tool\\"');
  });

  it("makes the model answer after the last round of lookups", async () => {
    const lookup = () => calls(["past_checks", {}]);
    const m = model(...Array.from({ length: Limits.rounds + 2 }, lookup), text("Here are the latest checks."));
    expect(await agentAnswer("q", ctx(), deps(m.ask).d)).toBe("Here are the latest checks.");
    expect(m.requests.at(-1)?.tools).toBeUndefined();
    expect(m.requests[0]?.tools).toBeDefined();
  });

  it("sends the last chat turns before the question", async () => {
    const history: Turn[] = Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `m${i}` }));
    const m = model(text("hi"));
    await agentAnswer("and the other one?", ctx({ history }), deps(m.ask).d);
    const sent = m.requests[0]?.messages ?? [];
    expect(sent).toHaveLength(1 + Limits.chatTurns + 1);
    expect(sent[1]).toEqual({ role: "assistant", content: "m5" });
    expect(sent.at(-1)).toEqual({ role: "user", content: "and the other one?" });
  });

  it("asks for a longer answer when the person wants detail", async () => {
    const m = model(text("hi"));
    await agentAnswer("q", ctx({ profile: { ...DefaultProfile, length: "detailed" } }), deps(m.ask).d);
    expect(m.requests[0]?.maxTokens).toBe(800);
  });

  it("says the model is down when it does not answer", async () => {
    const m = model(new Error("timeout"));
    expect(await agentAnswer("q", ctx(), deps(m.ask).d)).toBe(Replies.modelDown);
  });

  it("says there are no tools when the inventory is empty", async () => {
    expect(await agentAnswer("q", ctx({ tools: [] }), deps(model().ask).d)).toBe(Replies.noTools);
  });
});

describe("groundingProblem", () => {
  const none = new Set<string>();
  it("passes talk that states no tool fact", () => {
    expect(groundingProblem("You're welcome! Anything else?", tools, none)).toBeNull();
    expect(groundingProblem("To change a drill bit, unplug it first and open the chuck.", tools, none)).toBeNull();
  });
  it("refuses a place, a holder or a condition it did not look up", () => {
    expect(groundingProblem("Try the middle of the room.", tools, none)).toMatch(/place/);
    expect(groundingProblem("Dana Saleh has it.", tools, none)).toMatch(/holder/);
    expect(groundingProblem("The drill is damaged.", tools, none)).toMatch(/about Portable Power Drill/);
    expect(groundingProblem("It is on the top shelf.", tools, none)).toMatch(/without looking/);
    expect(groundingProblem("It is stored somewhere safe.", tools, none)).toMatch(/without looking/);
  });
  it("accepts the same facts once looked up", () => {
    expect(groundingProblem("The torque wrench is kept in cabinet B; Dana Saleh has it.", tools, new Set(["eq-tw"]))).toBeNull();
    expect(groundingProblem("The drill was checked this morning and is in good condition.", tools, new Set(["eq-drill"]))).toBeNull();
  });
  it("refuses a place claim that is not the place looked up", () => {
    expect(groundingProblem("The drill is kept on the top shelf.", tools, new Set(["eq-drill"]))).toMatch(/not the one looked up/);
  });
  it("does not count a word shared by several tools as naming one", () => {
    expect(groundingProblem("A wrench is broken if its jaw slips.", tools, none)).toBeNull();
  });
});

describe("helpers", () => {
  it("cleanReply drops hidden thinking and cuts long text at a sentence", () => {
    expect(cleanReply("<think>hmm</think>\nHello.")).toBe("Hello.");
    const long = cleanReply("This is one sentence. ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(Limits.replyChars);
    expect(long.endsWith(".…")).toBe(true);
  });
  it("canRemember refuses empty, long and secret-looking text", () => {
    expect(canRemember("Prefers Arabic.")).toBe(true);
    expect(canRemember(" ")).toBe(false);
    expect(canRemember("x".repeat(201))).toBe(false);
    expect(canRemember("The api key is abc")).toBe(false);
    expect(canRemember("كلمة السر 1234")).toBe(false);
  });
});

describe("previousSession", () => {
  const min = 60_000;
  const t = (i: number, at: number): Turn => ({ role: i % 2 ? "assistant" : "user", text: `m${i}`, id: `m${i}`, at });
  it("is the block before the pause when a question starts a new session", () => {
    const history = [t(0, 0), t(1, 1 * min), t(2, 60 * min), t(3, 61 * min)];
    expect(previousSession(history, 120 * min)?.map((x) => x.id)).toEqual(["m2", "m3"]);
  });
  it("is null when the question continues the session, or the block is a lone message", () => {
    expect(previousSession([t(0, 0), t(1, min)], 5 * min)).toBeNull();
    expect(previousSession([t(0, 0)], 120 * min)).toBeNull();
    expect(previousSession([], 120 * min)).toBeNull();
  });
});

describe("summarizeSession", () => {
  const session: Turn[] = [{ role: "user", text: "where's the drill" }, { role: "assistant", text: "middle of the room" }];
  const log = memoryLogger();
  it("keeps the summary and the new, safe facts", async () => {
    const m = model(text(JSON.stringify({ summary: "The user asked where the drill is.", facts: ["Prefers short answers.", "My password is x", "Works Sundays."] })));
    expect(await summarizeSession(session, [{ id: "f1", text: "works sundays.", source: "ai" }], { ask: m.ask, log })).toEqual({
      summary: "The user asked where the drill is.", facts: ["Prefers short answers."],
    });
    expect(m.requests[0]?.schema?.name).toBe("session_memory");
    expect(String(m.requests[0]?.messages[1]?.content)).toBe("User: where's the drill\nAssistant: middle of the room");
  });
  it("is null when the model fails or answers badly", async () => {
    expect(await summarizeSession(session, [], { ask: model(new Error("down")).ask, log })).toBeNull();
    expect(await summarizeSession(session, [], { ask: model(text("not json")).ask, log })).toBeNull();
    expect(await summarizeSession(session, [], { ask: model(text('{"summary":"","facts":[]}')).ask, log })).toBeNull();
  });
});

describe("toolsIn and sameFact", () => {
  it("finds named tools and every tool a shared word could mean", () => {
    expect(toolsIn("where's the drill?", tools).map((t) => t.id)).toEqual(["eq-drill"]);
    expect(toolsIn("both wrenches please", tools).map((t) => t.id)).toEqual(["eq-tw", "eq-pw"]);
    expect(toolsIn("hello there", tools)).toEqual([]);
  });
  it("sameFact ignores case, spaces and the full stop", () => {
    expect(sameFact("Works Sundays.", " works  sundays")).toBe(true);
    expect(sameFact("Works Sundays.", "Works Mondays.")).toBe(false);
  });
});

describe("memory honesty, recaps and checks (second real-model run, 2026-12-12)", () => {
  const facts = [
    { id: "f1", text: "Checks the drill every Sunday.", source: "ai" as const },
    { id: "f2", text: "checks the drill every sunday", source: "ai" as const },
    { id: "f3", text: "Works the morning shift.", source: "ai" as const },
  ];
  it("sends back 'I've forgotten' when nothing was forgotten, then forgets every copy", async () => {
    const m = model(text("Done, I've forgotten that."), calls(["forget", { memoryId: "f1" }]), text("Done, I've forgotten that."));
    const { d, forgotten } = deps(m.ask);
    expect(await agentAnswer("forget that I check the drill every sunday", ctx({ facts }), d)).toBe("Done, I've forgotten that.");
    expect(forgotten).toEqual(["f1", "f2"]);
    expect(String(m.requests[1]?.messages.at(-1)?.content)).toContain("forgot something without a successful forget call");
  });
  it("lets it say there was nothing to forget", () => {
    expect(checkReply("There's nothing saved about that, so nothing to forget.", ctx(), new Set(), 0, 0)).toBeNull();
  });
  it("keeps the safe sentences of a recap rather than a list of places", async () => {
    const draft = "Last time we talked about your drill and the pipe wrench. The drill is kept on Shelf B. You also asked me to remember your Sunday checks.";
    const m = model(text(draft), text(draft), text(draft));
    const reply = await agentAnswer("what did we talk about last time?", ctx(), deps(m.ask).d);
    expect(reply).toBe("Last time we talked about your drill and the pipe wrench. You also asked me to remember your Sunday checks.");
  });
  it("hands over the latest checks when the question is about checks", async () => {
    const m = model(text("The latest was the drill, 2 hours ago."));
    await agentAnswer("what was the last check overall?", ctx({ now: new Date(Date.parse("2026-12-12T10:00:00Z")) }), deps(m.ask).d);
    const result = JSON.parse(String(m.requests[0]?.messages.at(-1)?.content));
    expect(result[0]).toEqual(expect.objectContaining({ tool: "Portable Power Drill", ago: "2 hours ago" }));
  });
  it("partOfDay and ago say the time in words", async () => {
    const { partOfDay, ago } = await import("./agent.ts");
    expect(partOfDay(Date.parse("2026-12-12T09:02:00Z"), "Asia/Riyadh")).toBe("afternoon");
    expect(partOfDay(Date.parse("2026-12-12T05:00:00Z"), "Asia/Riyadh")).toBe("morning");
    expect(ago(0, 30_000)).toBe("just now");
    expect(ago(0, 90 * 60_000)).toBe("2 hours ago");
    expect(ago(0, 3 * 86_400_000)).toBe("3 days ago");
  });
});

describe("live polish (third run, 2026-12-12)", () => {
  const history: Turn[] = [{ role: "user", text: "where is the drill" }, { role: "assistant", text: "It's in the middle of the room." }];
  it("doesn't look up the last tool for thanks, a joke or a goodbye", async () => {
    for (const q of ["thanks!", "ok bye", "lol", "Thank you so much", "tell me a joke"]) {
      const m = model(text("Anytime!"));
      await agentAnswer(q, ctx({ history }), deps(m.ask).d);
      expect(m.requests[0]?.messages.some((x) => x.role === "tool")).toBe(false);
    }
  });
  it("still looks it up for a real follow-up", async () => {
    for (const q of ["is it ok?", "and who has it?", "when was it checked?", "ok, where is that?"]) {
      const m = model(text("It's in the middle of the room."));
      await agentAnswer(q, ctx({ history }), deps(m.ask).d);
      expect(JSON.stringify(m.requests[0]?.messages)).toContain("eq-drill");
    }
  });
  it("may repeat a place the user asked about to say no, when it gives the real one", () => {
    const pwShelf: ToolRecord = { ...pipe, place: "Shelf A, row 1" };
    const c = ctx({ tools: [drill, torque, pwShelf] });
    expect(checkReply("No, it's not on Shelf B. The pipe wrench is kept on Shelf A, row 1.", c, new Set(["eq-pw"]), 0, 0, "is the pipe wrench on shelf B?")).toBeNull();
    expect(checkReply("Yes, it's on Shelf B.", c, new Set(["eq-pw"]), 0, 0, "is the pipe wrench on shelf B?")?.kind).toBe("fact");
    expect(checkReply("It's on Shelf C, row 1.", c, new Set(["eq-pw"]), 0, 0, "is the pipe wrench on shelf B?")?.kind).toBe("fact");
  });
});

describe("fewer unasked facts", () => {
  it("a full name looks up only that tool; a shared word alone looks up all", () => {
    expect(toolsIn("where is the torque wrench?", tools).map((t) => t.id)).toEqual(["eq-tw"]);
    expect(toolsIn("where is the wrench?", tools).map((t) => t.id)).toEqual(["eq-tw", "eq-pw"]);
  });
  it("summaries drop sentences with places, holders or conditions", async () => {
    const { withoutToolFacts } = await import("./agent.ts");
    expect(withoutToolFacts("The user asked about the gas detector. The gas detector is damaged. It is kept in Cabinet B. They asked which tools need maintenance.")).toBe(
      "The user asked about the gas detector. They asked which tools need maintenance.",
    );
  });
});

describe("fourth real-model run fixes (2026-12-12)", () => {
  it("sends back a technician's note that no check has", async () => {
    const unreviewed = { ...check(), state: "checked" as const, note: "" };
    const draft = "Employee One checked it this morning and the AI flagged a missing bit, but the technician's note overrides that.";
    const m = model(calls(["past_checks", { equipmentId: "eq-drill" }]), text(draft), text("Salem checked it 3 hours ago; the AI flagged a missing bit, and no technician has reviewed it yet."));
    const { d } = deps(m.ask, { checks: async () => [unreviewed] });
    expect(await agentAnswer("who checked the thing last?", ctx(), d)).toBe("Salem checked it 3 hours ago; the AI flagged a missing bit, and no technician has reviewed it yet.");
    expect(String(m.requests[2]?.messages.at(-1)?.content)).toContain("technician's note or review that no check has");
  });
  it("allows a note that a check really has", () => {
    expect(checkReply("The technician's note says the bit was replaced.", ctx(), new Set(["eq-drill"]), 0, 0, "", 1)).toBeNull();
  });
  it("hands over no tool facts for a how-to question or a memory request", async () => {
    for (const q of ["how do I change the drill bit?", "remember that I check the drill every Sunday", "how should I store the torque wrench?"]) {
      const m = model(calls(["remember", { fact: "Checks the drill every Sunday." }]), text("Sure."));
      await agentAnswer(q, ctx(), deps(m.ask).d);
      expect(m.requests[0]?.messages.some((x) => x.role === "tool")).toBe(false);
    }
    const asked = model(text("It's in the middle of the room."));
    await agentAnswer("how do I find where the drill is kept?", ctx(), deps(asked.ask).d);
    expect(asked.requests[0]?.messages.some((x) => x.role === "tool")).toBe(true);
  });
  it("treats facts that say the same thing as the same", () => {
    expect(sameFact("The user is on the morning shift.", "The user works the morning shift")).toBe(true);
    expect(sameFact("The user is on the morning shift.", "The user is on the night shift.")).toBe(false);
  });
  it("asks again when it doesn't give its name", () => {
    const named = ctx({ profile: { ...DefaultProfile, assistantName: "Nour" } });
    expect(checkReply("I'm the inventory assistant, I don't have a name.", named, new Set(), 0, 0, "what's your name?")?.kind).toBe("language");
    expect(checkReply("I'm Nour!", named, new Set(), 0, 0, "what's your name?")).toBeNull();
  });
});

describe("usefulHistory", () => {
  it("drops the old fixed help lines so a greeting doesn't pull in a tool", async () => {
    const history: Turn[] = [
      { role: "user", text: "hello" },
      { role: "assistant", text: Replies.notUnderstood },
      { role: "user", text: "where is the drill" },
      { role: "assistant", text: "The Portable Power Drill is kept here: middle of the room." },
    ];
    const { usefulHistory } = await import("./agent.ts");
    expect(usefulHistory(history).map((t) => t.text)).toEqual(["hello", "where is the drill", "The Portable Power Drill is kept here: middle of the room."]);
    const m = model(text("Hi!"));
    await agentAnswer("hi", ctx({ history }), deps(m.ask).d);
    expect(JSON.stringify(m.requests[0]?.messages)).not.toContain("torque wrench");
  });
});
