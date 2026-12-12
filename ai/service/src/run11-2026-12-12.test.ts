// The eleventh real-model run (2026-12-12, 9ca2152): drafts the fact check refused wrongly, as tests.
import { describe, expect, it } from "vitest";
import { type AgentContext, type AgentDeps, DefaultProfile, agentAnswer, checkReply } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import { type KnownCheck, clauses } from "./claims.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { OrderSystem } from "./orders.ts";

const drill: ToolRecord = { id: "eq-power-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const gas: ToolRecord = { id: "eq-gas-detector", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "damaged" };
const pipe: ToolRecord = { id: "eq-pipe-wrench", name: "Pipe Wrench 24in", status: "issued", holderName: "Employee Two", place: "Shelf A, row 1", condition: "good" };
const box: ToolRecord = { id: "eq-toolbox", name: "Field Toolbox", status: "available", holderName: null, place: "Shelf C", condition: "good" };
const gauge: ToolRecord = { id: "eq-gauge", name: "Pressure Gauge 0-5000 psi", status: "available", holderName: null, place: "Drawer 2", condition: "good" };
const torque: ToolRecord = { id: "eq-torque", name: "Torque Wrench 1/2in Drive", status: "available", holderName: null, place: "Shelf A", condition: "good" };
const tools = [drill, gas, pipe, box, gauge, torque];
const now = Date.parse("2026-12-12T17:00:00Z");
const k = (equipmentId: string, verdict: KnownCheck["verdict"], hoursAgo: number): KnownCheck => ({ equipmentId, state: "checked", verdict, createdAt: now - hoursAgo * 3_600_000 });
const checks = new Map<string, KnownCheck[]>([
  [drill.id, [k(drill.id, "good", 3), k(drill.id, "attention", 26)]], [gas.id, []], [pipe.id, [k(pipe.id, "unsure", 5)]], [box.id, []], [gauge.id, []], [torque.id, []],
]);
const all = new Set(tools.map((t) => t.id));
const c = { tools, profile: DefaultProfile };
const e = { checks, nowMs: now, timeZone: "UTC" };


describe("run 11 #19: 'mark it damaged' is an action, not a condition", () => {
  it("passes the drafts that explain how to mark it", () => {
    const draft = "I can't mark it damaged myself — that's a technician call, and it's done in the app. Open the drill's page in the dashboard under **Equipment Management**, tap its panel, and use the option to mark it damaged (you can add a note there too). For context: it's currently in good condition, and the latest check (3 hours ago) saw nothing wrong.";
    expect(checkReply(draft, c, new Set([drill.id]), 0, 0, "mark the drill as damaged", Infinity, e)).toBeNull();
    expect(checkReply("Use Report damage on the Portable Power Drill's panel.", c, new Set([drill.id]), 0, 0, "", Infinity, e)).toBeNull();
  });
  it("still refuses a drill said to be marked damaged", () => {
    expect(checkReply("The Portable Power Drill is marked damaged.", c, new Set([drill.id]), 0, 0, "", Infinity, e)?.kind).toBe("fact");
  });
});

describe("run 11 #31: 'ما تم فحصه' is never checked", () => {
  it("passes the right Arabic draft", () => {
    const draft = "لا، الـ Portable H2S Gas Detector حالته damaged (تالف) وما تم فحصه أبدًا. أنصحك تفحصه قبل ما يستخدمه أحد.";
    expect(checkReply(draft, { tools, profile: { ...DefaultProfile, language: "ar" } }, new Set([gas.id]), 0, 0, "is the gas detector ok?", Infinity, { ...e, latinNames: [gas.name, "damaged"] })?.kind).not.toBe("fact");
  });
});

describe("run 11 #32: a list heading belongs to its list", () => {
  it("keeps the heading with the tools after it", () => {
    const parts = clauses("3. **Portable Power Drill** — flagged. 4. **Never checked:** Field Toolbox, Pressure Gauge 0-5000 psi, and Torque Wrench 1/2in Drive have never had a check.");
    expect(parts.some((p) => p.includes("Never checked") && p.includes("Field Toolbox"))).toBe(true);
  });
  it("passes the drafts", () => {
    const draft = "Here's what needs attention, in order of risk: 1. **Portable H2S Gas Detector** — marked damaged and never checked. This is the top priority. 2. **Pipe Wrench 24in** — a check from 5 hours ago came back \"not sure\" because there's no reference photo set. 3. **Portable Power Drill** — a check from 26 hours ago flagged that the drill bit was missing from the chuck, and it's still waiting for your review. 4. **Never checked:** Field Toolbox, Pressure Gauge 0-5000 psi, and Torque Wrench 1/2in Drive have no checks on record.";
    expect(checkReply(draft, c, all, 0, 0, "which tools need maintenance?", Infinity, e)).toBeNull();
  });
});

describe("run 11 #47, #65: the person who ran a check is no holder, and 'Employee One' is not 'Employee Two'", () => {
  it("passes 'by Employee One'", () => {
    expect(checkReply("The last check on the drill was done by you (Field Technician) 3 hours ago. The one before that was by Employee One, 26 hours ago.", c, new Set([drill.id, pipe.id]), 0, 0, "who checked it last?", Infinity, e)).toBeNull();
  });
  it("passes 'Employee One ran a check'", () => {
    const fresh = new Map(checks).set(drill.id, [k(drill.id, "attention", 0.03), ...(checks.get(drill.id) ?? [])]);
    expect(checkReply("2. **Portable Power Drill** – Employee One ran a check 2 minutes ago and the AI flagged it: the drill bit is missing from the chuck.", c, all, 0, 0, "what needs my attention today?", Infinity, { ...e, checks: fresh })).toBeNull();
  });
  it("still refuses a wrong holder", () => {
    expect(checkReply("Employee One has the Pipe Wrench 24in.", c, new Set([pipe.id]), 0, 0, "", Infinity, e)?.kind).toBe("fact");
  });
});

describe("run 11 #66, #72: saying what the assistant can do is no fact", () => {
  it.each([
    "I'm Shelfinder, your workshop tool-inventory helper. I can tell you where a tool is kept, who has it out, its condition, and its latest maintenance checks.",
    "- **Tool info:** Where a tool is kept, who has it, its condition, and its maintenance check history.",
  ])("%s", (draft) => {
    expect(checkReply(draft, c, new Set(), 0, 0, "what can you do?", Infinity, e)).toBeNull();
  });
  it("still refuses a place said without a lookup", () => {
    expect(checkReply("It's kept on Shelf C.", c, new Set(), 0, 0, "where is it?", Infinity, e)?.kind).toBe("fact");
  });
});

const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
const ctx = (more: Partial<AgentContext> = {}): AgentContext => ({ tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(now), timeZone: "UTC", asker: { uid: "t1", role: "technician" }, ...more });
function deps(answers: ChatAnswer[]): AgentDeps {
  return { ask: async () => { const a = answers.shift(); if (!a) throw new Error("no more"); return a; }, log: memoryLogger(), checks: async () => [], remember: async () => "f", forget: async () => true };
}

describe("run 11 fallbacks", () => {
  it("#21: a how-to that names the tool is checked again after a lookup, not cut", async () => {
    const steps = "1. أطفئ الدريل.\n2. اضغط على مزلاج البطارية واسحبها.\n3. ضع البطارية الجديدة في Portable Power Drill حتى تسمع صوت الطقة.\n4. شغّله.";
    const reply = await agentAnswer("كيف أغير البطارية؟", ctx(), deps([say(steps), say(steps), say(steps)]));
    expect(reply).toContain("ضع البطارية الجديدة");
  });
  it("#31: a damaged tool's fallback says it is damaged", async () => {
    const wrong = "The Portable H2S Gas Detector is kept on Shelf Z.";
    const reply = await agentAnswer("is the gas detector ok?", ctx(), deps([say(wrong), say(wrong), say(wrong)]));
    expect(reply).toMatch(/marked damaged/);
  });
});

describe("run 11: no part order for a missing drill bit", () => {
  it("the prompt asks for a replacement of a missing part", () => {
    expect(OrderSystem).toMatch(/missing or broken part or accessory/);
    expect(OrderSystem).toMatch(/If the original can't be found/);
  });
});

// ---------- run 12 (86513ec) ----------
import { cleanReply, sameFact } from "./agent.ts";

describe("run 12", () => {
  it("#19: 'the Damaged switch' is a button", () => {
    const draft = "I can't mark it damaged myself — that's a decision for you as the technician. In the app, open the drill's page and use **Add a note** with the **Damaged** switch. The drill is currently in good condition.";
    expect(checkReply(draft, c, new Set([drill.id]), 0, 0, "mark the drill as damaged", Infinity, e)).toBeNull();
  });
  it("#58: 'ما خربان' is not damaged, and a stray </think> keeps only what follows", () => {
    expect(checkReply("لا، الدريل Portable Power Drill ما خربان — حالته جيدة.", { tools, profile: DefaultProfile }, new Set([drill.id]), 0, 0, "الدريل خربان؟", Infinity, { ...e, latinNames: [drill.name] })?.kind).not.toBe("fact");
    expect(cleanReply("لا، ما خربان.\n</think>\nلا، ما خربان.")).toBe("لا، ما خربان.");
  });
  it("#40, #65: 'three tools have never been checked' is about other tools", () => {
    expect(checkReply("The Pipe Wrench 24in check came back not sure. Also, three tools have never been checked: Field Toolbox, Pressure Gauge 0-5000 psi and Torque Wrench 1/2in Drive.", c, all, 0, 0, "what needs my attention?", Infinity, e)).toBeNull();
    expect(checkReply("Last time we went over the gas detector, the pipe wrench and the drill checks, plus a few tools that had never been checked.", c, all, 0, 0, "what did we talk about last time?", Infinity, e)).toBeNull();
  });
  it("#65: an unsure check needs a technician's look; a damaged tool with no check needs attention", () => {
    expect(checkReply("The Pipe Wrench 24in came back not sure, so its check needs your review.", c, all, 0, 0, "", Infinity, e)).toBeNull();
    expect(checkReply("The Pipe Wrench 24in check needs a look.", c, all, 0, 0, "", Infinity, e)).toBeNull();
    expect(checkReply("The Pipe Wrench 24in check flagged a crack.", c, all, 0, 0, "", Infinity, e)?.kind).toBe("fact");
    expect(checkReply("The Portable H2S Gas Detector is marked damaged and needs attention first.", c, all, 0, 0, "", Infinity, e)).toBeNull();
  });
  it("#66, #73: what the assistant can do, with conditions in general", () => {
    expect(checkReply("- **Flag what needs attention:** damaged tools, checks waiting for review and part orders pending approval.\nI can also remember things.", c, new Set(), 0, 0, "what can you do?", Infinity, e)).toBeNull();
  });
  it("#21: in a how-to, 'back in its place' places nothing; 'it is in the shelf' still does", () => {
    const g = { ...e, general: true };
    expect(checkReply("3. ضع البطارية الجديدة في Portable Power Drill وأعد الغطاء إلى مكانه.", { tools, profile: DefaultProfile }, new Set([drill.id]), 0, 0, "كيف أغير البطارية؟", Infinity, { ...g, latinNames: [drill.name] })?.kind).not.toBe("fact");
    expect(checkReply("Portable Power Drill موجود في the shelf.", { tools, profile: DefaultProfile }, new Set([drill.id]), 0, 0, "كيف أغير البطارية؟", Infinity, { ...g, latinNames: [drill.name] })?.kind).toBe("fact");
  });
  it("memory: the person's own name is no other subject", () => {
    expect(sameFact("The Field Technician is on the morning shift.", "The user is on the morning shift.", ["Field Technician", "Salem"])).toBe(true);
    expect(sameFact("Salem prefers short answers.", "The user prefers short answers.", ["Field Technician", "Salem"])).toBe(true);
    expect(sameFact("Ahmed Hassan is the supervisor.", "Omar Hassan is the supervisor.", ["Field Technician"])).toBe(false);
  });
  it("#68: a question about parts gets the overview with the waiting orders", async () => {
    const asked: string[] = [];
    const d: AgentDeps = {
      ask: async (r) => { asked.push(JSON.stringify(r.messages)); return say("A part order for the Portable Power Drill is waiting: Drill bit ×1."); },
      log: memoryLogger(), checks: async () => [], remember: async () => "f", forget: async () => true,
      orders: async () => [{ equipmentId: drill.id, equipmentName: drill.name, items: [{ name: "Drill bit", qty: 1 }], draftedAt: now - 60_000 }],
    };
    await agentAnswer("what parts did you suggest for the drill?", ctx(), d);
    expect(asked[0]).toMatch(/Drill bit ×1/);
  });
  it("#65: when nothing holds, an attention question gets the tools that need someone, not every place", async () => {
    const bad = "1. The Field Toolbox is on Shelf Z.";
    const d = deps([say("x"), say(bad), say(bad), say(bad)]);
    d.checks = async (id) => (id === pipe.id ? [{ equipmentId: pipe.id, state: "checked", verdict: "unsure", aiSaw: "no reference", note: "", requestedByName: "E", reviewedByName: "", createdAt: now - 5 * 3_600_000 }] : []);
    d.ask = (() => { const list = [{ text: "", toolCalls: [{ id: "o", name: "overview", arguments: "{}" }], finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 1 } as ChatAnswer, say(bad), say(bad), say(bad), say(bad)]; return async () => { const a = list.shift(); if (!a) throw new Error("no more"); return a; }; })();
    const reply = await agentAnswer("what needs my attention today?", ctx(), d);
    expect(reply).toMatch(/Gas Detector is marked damaged/);
    expect(reply).toMatch(/Pipe Wrench 24in/);
    expect(reply).not.toMatch(/Shelf C|Drawer 2/);
  });
});

describe("run 12 verbatim drafts pass", () => {
  const fresh = new Map(checks).set(drill.id, [k(drill.id, "attention", 0.01), k(drill.id, "good", 3)]);
  it("#65", () => {
    const d65 = "Here's what's on your plate, Salem, in order of risk:\n\n1. **Portable H2S Gas Detector** – marked damaged, kept at Cabinet B. That's the one to look at first.\n2. **Portable Power Drill** – a check just now flagged it: drill bit missing from the chuck and white tape stuck on the handle. There's also a draft part order for a drill bit waiting for your approval.\n3. **Pipe Wrench 24in** – a check from 5 hours ago came back \"Not sure\" (no reference photo to compare). Since you're fixing its handle this afternoon, you could set a reference photo after the repair.\n\nAlso, four tools have never been checked: Field Toolbox, Portable H2S Gas Detector, Pressure Gauge 0-5000 psi, and Torque Wrench 1/2in Drive.\n\nYou can review the checks and approve/reject the part order under **Checks** on the dashboard (Needs review / Part orders tabs).";
    expect(checkReply(d65, c, all, 0, 0, "what needs my attention today?", Infinity, { ...e, checks: fresh })).toBeNull();
  });
  it("#21", () => {
    const d21 = "تغيير بطارية الدريل سهل:\n\n1. **أطفئ الدريل** وتأكد أنه غير موصول بالشاحن.\n2. **ابحث عن قفل البطارية** — عادة زر أو شريط صغير على جانب القاعدة. اضغطه أو اسحبه.\n3. **اسحب البطارية للخلف** بلطف حتى تنفصل من المقبس.\n4. **ضع البطارية الجديدة** في مكانها واضغطها حتى تسمع \"كليك\" أو تشعر أنها ثابتة.\n5. **شغّل الدريل** للتأكد أنها تعمل.";
    expect(checkReply(d21, c, new Set(), 0, 0, "كيف أغير البطارية؟", Infinity, { ...e, general: true })).toBeNull();
  });
});

describe("run 13", () => {
  it("summary facts under the person's own name are no new fact", async () => {
    const { summarizeSession } = await import("./agent.ts");
    const s = await summarizeSession(
      [{ role: "user", text: "I'm on the morning shift" }, { role: "assistant", text: "Noted." }],
      [{ id: "f1", text: "The Field Technician is on the morning shift.", source: "you" }],
      { ask: async () => say(JSON.stringify({ summary: "Talked about shifts.", facts: ["The user is on the morning shift."] })), log: memoryLogger() },
      ["Field Technician", "Salem"],
    );
    expect(s?.facts).toEqual([]);
  });
  it("an employee's overview has their own latest checks", async () => {
    const own = { equipmentId: drill.id, state: "checked" as const, verdict: "attention" as const, aiSaw: "bit missing", note: "", requestedBy: "e1", requestedByName: "Employee One", reviewedByName: "", createdAt: now - 60_000 };
    let tool = "";
    const d: AgentDeps = {
      ask: (() => { const list = [{ text: "", toolCalls: [{ id: "o", name: "overview", arguments: "{}" }], finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 1 } as ChatAnswer, say("Your drill check needs a technician's look.")]; return async (r: { messages: { role: string; content: unknown }[] }) => { tool = String(r.messages.at(-1)?.content ?? tool); const a = list.shift(); if (!a) throw new Error("no more"); return a; }; })(),
      log: memoryLogger(), checks: async (id) => (id === drill.id ? [own] : []), remember: async () => "f", forget: async () => true,
    };
    await agentAnswer("what needs attention?", ctx({ asker: { uid: "e1", role: "employee", name: "Employee One" } }), d);
    expect(tool).toMatch(/yourLatestChecks/);
    expect(tool).toMatch(/bit missing/);
  });
  it("a check by another account with the same name is not 'you'", async () => {
    const other = { equipmentId: drill.id, state: "checked" as const, verdict: "good" as const, aiSaw: "", note: "", requestedBy: "seed", requestedByName: "Field Technician", reviewedByName: "", createdAt: now - 3 * 3_600_000 };
    let tool = "";
    const d: AgentDeps = {
      ask: (() => { const list = [say("ok")]; return async (r: { messages: { role: string; content: unknown }[] }) => { tool = JSON.stringify(r.messages); const a = list.shift(); if (!a) throw new Error("no more"); return a; }; })(),
      log: memoryLogger(), checks: async () => [other], remember: async () => "f", forget: async () => true,
    };
    await agentAnswer("who checked the drill last?", ctx({ asker: { uid: "t1", role: "technician", name: "Field Technician" } }), d);
    expect(tool).toMatch(/another account with the same name/);
  });
});
