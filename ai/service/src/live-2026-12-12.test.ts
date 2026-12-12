// Salem's first chats with the live assistant (2026-12-12, 6207697): "name the users" got a refusal,
// and "how many tools are available?" looked up five of six tools and counted a damaged one.
import { describe, expect, it } from "vitest";
import { type AgentContext, type AgentDeps, AboutInventory, AboutPeople, DefaultProfile, type PersonRecord, agentAnswer, checkReply, functionsFor, systemPrompt } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const drill: ToolRecord = { id: "eq-power-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const gas: ToolRecord = { id: "eq-gas-detector", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "damaged" };
const pipe: ToolRecord = { id: "eq-pipe-wrench", name: "Pipe Wrench 24in", status: "issued", holderName: "Employee Two", place: "Shelf A, row 1", condition: "good" };
const box: ToolRecord = { id: "eq-field-toolbox", name: "Field Toolbox", status: "available", holderName: null, place: "Shelf C", condition: "good" };
const gauge: ToolRecord = { id: "eq-pressure-gauge", name: "Pressure Gauge 0-5000 psi", status: "available", holderName: null, place: "Drawer 2", condition: "good" };
const torque: ToolRecord = { id: "eq-torque-wrench", name: "Torque Wrench 1/2in Drive", status: "available", holderName: null, place: "Shelf A", condition: "good" };
const tools = [box, gas, pipe, drill, gauge, torque];
const now = Date.parse("2026-12-12T19:40:00Z");

const everyone: PersonRecord[] = [
  { uid: "u-admin", name: "Admin User", role: "admin", active: true },
  { uid: "u-tech", name: "Field Technician", role: "technician", active: true },
  { uid: "u-e1", name: "Employee One", role: "employee", active: true },
  { uid: "u-e2", name: "Employee Two", role: "employee", active: true },
  { uid: "u-old", name: "Old Account", role: "employee", active: false },
];

const ctx = (role: "admin" | "technician" | "employee" = "admin", uid = "u-admin"): AgentContext => ({
  tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(now), timeZone: "Asia/Riyadh",
  asker: { uid, role, name: everyone.find((p) => p.uid === uid)?.name ?? "" },
});
const say = (text: string): ChatAnswer => ({ text, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
const call = (name: string, args: unknown = {}): ChatAnswer => ({ text: "", toolCalls: [{ id: `c-${name}`, name, arguments: JSON.stringify(args) }], finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 1 });

/** Deps whose model gives the answers in order; every message list it was sent is kept. */
function deps(answers: ChatAnswer[], people: PersonRecord[] | null = everyone): AgentDeps & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    ask: async (r) => { sent.push(JSON.stringify(r.messages)); const a = answers.shift(); if (!a) throw new Error("no more"); return a; },
    log: memoryLogger(),
    checks: async () => [],
    remember: async () => "f",
    forget: async () => true,
    ...(people === null ? {} : { people: async () => people }),
  };
}
/** The result of the function call named in the messages last sent. */
function result(d: { sent: string[] }, name: string): Record<string, unknown> {
  const messages = JSON.parse(d.sent.at(-1) ?? "[]") as { role: string; content: string | null; tool_calls?: { id: string; function: { name: string } }[] }[];
  const id = messages.flatMap((m) => m.tool_calls ?? []).find((c) => c.function.name === name)?.id;
  const tool = messages.find((m) => m.role === "tool" && (m as { tool_call_id?: string }).tool_call_id === id);
  return JSON.parse(tool?.content ?? "null") as Record<string, unknown>;
}

describe("the questions that need the whole inventory or the people list", () => {
  it.each(["how many toold are available?", "how many tools are available?", "list all the tools", "which tools are free right now?", "what tools do we have?", "كم أداة متاحة؟", "الأدوات المتاحة"])("%s is about the inventory", (q) => {
    expect(AboutInventory.test(q)).toBe(true);
  });
  it.each(["where is the drill?", "how do I change the drill battery?", "hi"])("%s is not", (q) => {
    expect(AboutInventory.test(q)).toBe(false);
  });
  it.each(["i want you to name the users mr shelfinder", "who are the technicians?", "list the employees", "من هم المستخدمين؟"])("%s is about people", (q) => {
    expect(AboutPeople.test(q)).toBe(true);
  });
  it("both functions are offered", () => {
    const names = functionsFor(ctx()).map((f) => (f as { function: { name: string } }).function.name);
    expect(names).toEqual(expect.arrayContaining(["inventory", "people"]));
  });
});

describe("live: how many tools are available?", () => {
  const right = "5 of the 6 tools aren't issued, but the Portable H2S Gas Detector is marked damaged, so 4 are ready to use: the Field Toolbox, Portable Power Drill, Pressure Gauge 0-5000 psi and Torque Wrench 1/2in Drive. The Pipe Wrench 24in is issued to Employee Two.";
  it("hands the model every tool before it answers, with the damaged one not ready", async () => {
    const d = deps([say(right)]);
    const reply = await agentAnswer("how many toold are available?", ctx(), d);
    expect(reply).toBe(right);
    const inv = result(d, "inventory");
    expect(inv.totalTools).toBe(6);
    expect(inv.readyToUse).toBe(4);
    const listed = inv.tools as { name: string; status: string }[];
    expect(listed.map((t) => t.name)).toContain(torque.name);
    expect(listed.find((t) => t.name === gas.name)?.status).toMatch(/damaged: not ready/);
  });
  it("a tool_info call for all six looks up all six", async () => {
    const d = deps([call("tool_info", { equipmentIds: tools.map((t) => t.id) }), say(right)]);
    await agentAnswer("tell me about every tool", { ...ctx() }, d);
    const looked = result(d, "tool_info") as unknown as { name: string }[];
    expect(looked.map((t) => t.name)).toContain(torque.name);
    expect(looked).toHaveLength(6);
  });
  it("still refuses a wrong holder after the inventory lookup", () => {
    const all = new Set(tools.map((t) => t.id));
    expect(checkReply("The Torque Wrench 1/2in Drive is issued to Employee One.", { tools, profile: DefaultProfile }, all, 0, 0, "how many tools are available?", Infinity, {})?.kind).toBe("fact");
  });
});

describe("live: name the users", () => {
  const draft = "Here are the people with an account:\n- Admin User (admin)\n- Field Technician (technician)\n- Employee One (employee)\n- Employee Two (employee), who has the Pipe Wrench 24in\n- Old Account (employee, turned off)";
  it("an admin gets every account, with roles and the tools out", async () => {
    const d = deps([say(draft)]);
    const reply = await agentAnswer("i want you to name the users mr shelfinder", ctx(), d);
    expect(reply).toBe(draft);
    const p = result(d, "people") as { count: number; people: { name: string; role: string; account?: string; toolsOut: unknown; note?: string }[] };
    expect(p.count).toBe(5);
    expect(p.people[0]).toMatchObject({ name: "Admin User", role: "admin", note: "this is the user you are talking to" });
    expect(p.people.find((x) => x.name === "Employee Two")?.toolsOut).toEqual([pipe.name]);
    expect(p.people.find((x) => x.name === "Old Account")?.account).toBe("turned off");
    expect(JSON.stringify(p)).not.toMatch(/u-admin|u-e1|@/);
  });
  it("an employee sees only active employees and technicians, like the users rules", async () => {
    const d = deps([say("Field Technician is a technician; Employee One and Employee Two are employees.")]);
    await agentAnswer("who are the users?", ctx("employee", "u-e1"), d);
    const p = result(d, "people") as { people: { name: string; account?: string }[] };
    expect(p.people.map((x) => x.name)).toEqual(["Field Technician", "Employee One", "Employee Two"]);
    expect(p.people.every((x) => x.account === undefined)).toBe(true);
  });
  it("says it couldn't read the list when the read fails", async () => {
    const d: AgentDeps & { sent: string[] } = { ...deps([say("I couldn't read the people list just now.")]), people: async () => { throw new Error("denied"); } };
    await agentAnswer("name the users", ctx(), d);
    expect(result(d, "people")).toEqual({ error: "The list of people could not be read right now." });
  });
  it("passes the draft that lists people and the holder", () => {
    expect(checkReply(draft, { tools, profile: DefaultProfile }, new Set(tools.map((t) => t.id)), 0, 0, "name the users", Infinity, {})).toBeNull();
  });
});

describe("live: the assistant's name", () => {
  it("tells the model each person sets the name themselves", () => {
    expect(systemPrompt(ctx())).toMatch(/each person sets it for themselves under Assistant > Your assistant on the dashboard/);
  });
  it("tells an employee there is no rename setting on the phone yet (run 2efeb60)", () => {
    const p = systemPrompt(ctx("employee", "u-e1"));
    expect(p).toMatch(/the phone app has no setting for it yet, so this user can't rename you for now/);
    expect(p).not.toMatch(/sets it for themselves under Assistant/);
  });
});

describe("run 2efeb60 #16: a count after a list is about no one tool", () => {
  const listed = [
    { ...box, place: "Floor bay C" }, gas, pipe, drill, { ...gauge, place: "Shelf A, row 2" }, { ...torque, place: "Shelf A, row 1" },
  ];
  const draft = "Here are all 6 tools in the inventory:\n\n1. **Field Toolbox** — Floor bay C — available, good\n2. **Portable H2S Gas Detector** — Cabinet B — marked damaged, not ready to use\n3. **Pipe Wrench 24in** — Shelf A, row 1 — issued to Employee Two, good\n4. **Portable Power Drill** — middle of the room — available, good\n5. **Pressure Gauge 0-5000 psi** — Shelf A, row 2 — available, good\n6. **Torque Wrench 1/2in Drive** — Shelf A, row 1 — available, good\n\nSo 4 are ready to use, 1 is out on loan, and 1 is in repair.";
  const all = new Set(listed.map((t) => t.id));
  it("passes the right draft", () => {
    expect(checkReply(draft, { tools: listed, profile: DefaultProfile }, all, 0, 0, "list all the tools", Infinity, {})).toBeNull();
  });
  it("still refuses the torque wrench said to be out on loan", () => {
    expect(checkReply("The Torque Wrench 1/2in Drive is out on loan.", { tools: listed, profile: DefaultProfile }, all, 0, 0, "list all the tools", Infinity, {})?.kind).toBe("fact");
  });
});

describe("live 21:20Z: who can use the phone app and the dashboard", () => {
  it("says it per person: staff use both, employees the phone only, a turned-off account nothing", async () => {
    const d = deps([say("Everyone with an active account can use the phone app; Administrator and Field Technician can also open the dashboard.")]);
    await agentAnswer("name all the users that have access to dashboard, users that can access the application", ctx(), d);
    const p = result(d, "people") as { access: string; people: { name: string; canUse: string }[] };
    const by = Object.fromEntries(p.people.map((x) => [x.name, x.canUse]));
    expect(by["Admin User"]).toBe("the phone app and the dashboard");
    expect(by["Field Technician"]).toBe("the phone app and the dashboard");
    expect(by["Employee One"]).toBe("the phone app only");
    expect(by["Old Account"]).toMatch(/turned off/);
    expect(p.access).toMatch(/Everyone with an account that is on can sign in to the phone app/);
  });
});
