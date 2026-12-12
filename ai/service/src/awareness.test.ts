// The assistant knows the app and who it is talking to (Salem, 2026-12-12), and its overview gives
// each role only what that role may hear.
import { describe, expect, it } from "vitest";
import { type AgentContext, type AgentDeps, type CheckRecord, DefaultProfile, agentAnswer, systemPrompt } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import { appGuide } from "./app-guide.ts";
import type { ChatAnswer, ChatRequest } from "./llm.ts";
import { memoryLogger } from "./log.ts";

const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
const gas: ToolRecord = { id: "eq-gas", name: "Portable H2S Gas Detector", status: "available", holderName: null, place: "Cabinet B", condition: "damaged" };
const pipe: ToolRecord = { id: "eq-pipe", name: "Pipe Wrench 24in", status: "issued", holderName: "Lina Haddad", place: "Shelf A", condition: "good" };
const tools = [drill, gas, pipe];
const now = Date.parse("2026-12-12T13:00:00Z");
const ctx = (asker: AgentContext["asker"]): AgentContext => ({ tools, profile: DefaultProfile, facts: [], episodes: [], history: [], now: new Date(now), timeZone: "UTC", asker });
const check = (equipmentId: string, more: Partial<CheckRecord> = {}): CheckRecord => ({
  equipmentId, state: "checked", verdict: "attention", aiSaw: "cracked housing", note: "", requestedByName: "Lina Haddad", reviewedByName: "", createdAt: now - 3_600_000, ...more,
});
const call = (name: string): ChatAnswer => ({ text: "", toolCalls: [{ id: "c1", name, arguments: "{}" }], finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, ms: 1 });
const say = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });

function run(answers: ChatAnswer[], checks: Record<string, CheckRecord[]>) {
  const requests: ChatRequest[] = [];
  const deps: AgentDeps = {
    ask: async (r) => { requests.push(structuredClone(r)); const a = answers.shift(); if (!a) throw new Error("no more"); return a; },
    log: memoryLogger(), checks: async (id) => (id ? checks[id] ?? [] : Object.values(checks).flat()), remember: async () => "f1", forget: async () => true,
  };
  return { deps, requests, overview: () => JSON.parse(String(requests.at(-1)?.messages.find((m) => m.role === "tool" && String(m.content).includes("damagedTools"))?.content ?? "{}")) as Record<string, unknown> };
}

describe("the app guide", () => {
  it("names the person and their role, and shows the dashboard only to staff", () => {
    const tech = appGuide("technician", "Salem").join("\n");
    expect(tech).toMatch(/Salem, a technician/);
    expect(tech).toMatch(/Checks: tabs Needs review, All checks and Part orders/);
    expect(tech).toMatch(/Approve order/);
    expect(tech).toMatch(/Alerts \(technicians and admins\)/);
    const employee = appGuide("employee", "Lina").join("\n");
    expect(employee).toMatch(/Lina, an employee/);
    expect(employee).not.toMatch(/Dashboard on a computer|Approve order|Alerts \(/);
    expect(employee).toMatch(/a technician handles parts/);
    expect(employee).toMatch(/Never tell an employee to open the dashboard/);
  });
  it("treats an unreadable role as an employee", () => {
    expect(appGuide(null, "").join("\n")).toMatch(/could not be read; treat them as an employee/);
  });
  it("is in the system prompt, after the fixed rules and before the person's own settings", () => {
    const prompt = systemPrompt(ctx({ uid: "u1", role: "admin", name: "Salem" }));
    expect(prompt).toMatch(/Salem, an admin/);
    expect(prompt.indexOf("Who you are talking to")).toBeLessThan(prompt.indexOf("This user:"));
    expect(prompt.indexOf("Facts about the inventory")).toBeLessThan(prompt.indexOf("Who you are talking to"));
  });
});

describe("overview", () => {
  const checks = { "eq-drill": [check("eq-drill")], "eq-pipe": [check("eq-pipe", { verdict: "good" })] };
  it("gives a technician the checks waiting, the damaged tools and the tools never checked", async () => {
    const r = run([call("overview"), say("The Portable H2S Gas Detector is marked damaged. The Portable Power Drill's check needs your review.")], checks);
    const reply = await agentAnswer("what needs my attention?", ctx({ uid: "t1", role: "technician", name: "Salem" }), r.deps);
    expect(reply).toMatch(/Gas Detector is marked damaged/);
    const o = r.overview();
    expect(JSON.stringify(o.checksWaitingForReview)).toMatch(/Portable Power Drill/);
    expect(JSON.stringify(o.checksWaitingForReview)).toMatch(/cracked housing/);
    expect(JSON.stringify(o.damagedTools)).toMatch(/Gas Detector/);
    expect(o.neverChecked).toEqual(["Portable H2S Gas Detector"]);
  });
  it("gives a technician the part orders waiting, and an employee none", async () => {
    const r = run([call("overview"), say("A part order for the Portable Power Drill is waiting for you.")], checks);
    r.deps.orders = async () => [{ equipmentId: "eq-drill", equipmentName: "Portable Power Drill", items: [{ name: "Drill bit set", qty: 1 }], draftedAt: now - 600_000 }];
    await agentAnswer("what needs my attention?", ctx({ uid: "t1", role: "technician", name: "Salem" }), r.deps);
    expect(JSON.stringify(r.overview().partOrdersWaiting)).toMatch(/Drill bit set ×1/);
    const e = run([call("overview"), say("Avoid the Portable H2S Gas Detector for now.")], checks);
    let asked = false;
    e.deps.orders = async () => { asked = true; return []; };
    await agentAnswer("anything I should know?", ctx({ uid: "e1", role: "employee", name: "Lina Haddad" }), e.deps);
    expect(asked).toBe(false);
    expect(e.overview().partOrdersWaiting).toBeUndefined();
  });
  it("gives an employee the damaged tools and their own tools, never the review queue", async () => {
    const r = run([call("overview"), say("Avoid the Portable H2S Gas Detector for now. You have the Pipe Wrench 24in.")], checks);
    await agentAnswer("anything I should know?", ctx({ uid: "e1", role: "employee", name: "Lina Haddad" }), r.deps);
    const o = r.overview();
    expect(o.checksWaitingForReview).toBeUndefined();
    expect(JSON.stringify(o)).not.toMatch(/cracked housing/);
    expect(o.yourTools).toEqual(["Pipe Wrench 24in"]);
    expect(JSON.stringify(o.damagedTools)).toMatch(/Gas Detector/);
  });
});
