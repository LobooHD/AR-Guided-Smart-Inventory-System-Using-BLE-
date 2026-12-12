import { describe, expect, it } from "vitest";
import { Replies, type ToolRecord } from "./answer.ts";
import { configFrom } from "./config.ts";
import { localReference, toolFrom } from "./firestore-store.ts";
import type { ChatAnswer } from "./llm.ts";
import { type CheckPhotos, type Label, Notes } from "./inspect.ts";
import { memoryLogger } from "./log.ts";
import { type Question, type State, createService } from "./service.ts";

const wrench: ToolRecord = { id: "eq-1", name: "Wrench", status: "available", holderName: null, place: "middle of the room" };
const pick = (id: string): ChatAnswer => ({ text: "", toolCalls: [{ name: "where_is", arguments: JSON.stringify({ equipmentId: id }) }], finishReason: "tool_calls", promptTokens: 0, completionTokens: 0, ms: 1 });
const q = (id: string, uid = "u1"): Question => ({ uid, id, text: "Where is the wrench?" });

function setup(options: { checks?: Record<string, CheckPhotos | null>; failLabel?: boolean; ask?: () => Promise<ChatAnswer>; failReply?: boolean; failBeat?: boolean; failTools?: boolean; modelUp?: () => Promise<boolean>; answered?: string[] } = {}) {
  const replies: { key: string; text: string }[] = [];
  const labels: { id: string; label: Label }[] = [];
  const beats: State[] = [];
  let asked = 0;
  let active = 0;
  let mostActive = 0;
  const log = memoryLogger();
  const service = createService({
    log, now: () => 0,
    modelUp: options.modelUp ?? (async () => true),
    ask: async () => {
      asked++;
      active++;
      mostActive = Math.max(mostActive, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return options.ask ? options.ask() : pick("eq-1");
    },
    store: {
      async tools() { if (options.failTools) throw new Error("offline"); return [wrench]; },
      async answered(question) { return (options.answered ?? []).includes(question.id); },
      async reply(question, text) {
        if (options.failReply) throw new Error("permission-denied");
        const key = `${question.uid}/${question.id}`;
        if (replies.some((r) => r.key === key)) return false;
        replies.push({ key, text });
        return true;
      },
      async heartbeat(state) { if (options.failBeat) throw new Error("offline"); beats.push(state); },
      async check(id) { return options.checks?.[id] ?? null; },
      async label(id, label) { if (options.failLabel) throw new Error("permission-denied"); labels.push({ id, label }); },
    },
  });
  return { service, replies, labels, beats, log, mostActive: () => mostActive, asked: () => asked };
}

describe("service loop", () => {
  it("answers a question once and returns to ready", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies).toEqual([{ key: "u1/q1", text: "The Wrench is kept here: middle of the room." }]);
    expect(s.beats).toEqual(["busy", "ready"]);
    expect(s.log.lines.map((l) => l.kind)).toEqual(["question", "model-choice", "answered"]);
  });
  it("ignores a question it has already taken", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    s.service.submit(q("q1"));
    await s.service.idle();
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies).toHaveLength(1);
  });
  it("treats the same id from two people as two questions", async () => {
    const s = setup();
    s.service.submit(q("q1", "u1"));
    s.service.submit(q("q1", "u2"));
    await s.service.idle();
    expect(s.replies.map((r) => r.key)).toEqual(["u1/q1", "u2/q1"]);
  });
  it("sends the model one request at a time, in order", async () => {
    const s = setup();
    for (let i = 0; i < 5; i++) s.service.submit(q(`q${i}`));
    await s.service.idle();
    expect(s.mostActive()).toBe(1);
    expect(s.replies.map((r) => r.key)).toEqual(["u1/q0", "u1/q1", "u1/q2", "u1/q3", "u1/q4"]);
  });
  it("answers questions that arrive after it went idle", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    await s.service.idle();
    s.service.submit(q("q2"));
    await s.service.idle();
    expect(s.replies).toHaveLength(2);
    expect(s.beats).toEqual(["busy", "ready", "busy", "ready"]);
  });
  it("tells the person when the model is down", async () => {
    const s = setup({ ask: async () => { throw new Error("down"); } });
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies[0]?.text).toBe(Replies.modelDown);
  });
  it("logs a failed write or read and carries on with the next question", async () => {
    const s = setup({ failReply: true });
    s.service.submit(q("q1"));
    s.service.submit(q("q2"));
    await s.service.idle();
    expect(s.log.lines.filter((l) => l.kind === "question-error")).toHaveLength(2);
    const t = setup({ failTools: true });
    t.service.submit(q("q1"));
    await t.service.idle();
    expect(t.log.lines.at(-1)).toMatchObject({ kind: "question-error", question: "q1", error: "Error: offline" });
  });
  it("keeps answering when the heartbeat can't be written", async () => {
    const s = setup({ failBeat: true });
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies).toHaveLength(1);
    expect(s.log.lines.some((l) => l.kind === "heartbeat-error")).toBe(true);
  });
  it("does not ask the model about a question that already has its answer", async () => {
    const s = setup({ answered: ["q1"] });
    s.service.submit(q("q1"));
    s.service.submit(q("q2"));
    await s.service.idle();
    expect(s.asked()).toBe(1);
    expect(s.replies.map((r) => r.key)).toEqual(["u1/q2"]);
    expect(s.log.lines.filter((l) => l.kind === "already-answered")).toEqual([expect.objectContaining({ question: "q1" })]);
  });
  it("shows degraded instead of ready while the model is down, and logs each change once", async () => {
    let up = false;
    const s = setup({ modelUp: async () => up });
    await s.service.beat("ready");
    await s.service.beat("ready");
    up = true;
    await s.service.beat("ready");
    await s.service.beat("stopping");
    expect(s.beats).toEqual(["degraded", "degraded", "ready", "stopping"]);
    expect(s.log.lines.map((l) => l.kind)).toEqual(["model-down", "model-up"]);
  });
  it("treats a failing health check as down, and does not check while busy or stopping", async () => {
    let checks = 0;
    const s = setup({ modelUp: async () => { checks++; throw new Error("boom"); } });
    await s.service.beat("busy");
    await s.service.beat("stopping");
    expect(checks).toBe(0);
    await s.service.beat("ready");
    expect(s.beats).toEqual(["busy", "stopping", "degraded"]);
  });
  it("logs how long a question is, never what it says", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(JSON.stringify(s.log.lines)).not.toContain("Where is the wrench");
    expect(s.log.lines[0]).toMatchObject({ kind: "question", chars: 20 });
  });
});

describe("toolFrom", () => {
  it("joins a tool with its place's name", () => {
    expect(toolFrom("eq-1", { name: " Wrench ", status: "issued", holderName: "Dana" }, " middle of the room ")).toEqual({
      id: "eq-1", name: "Wrench", status: "issued", holderName: "Dana", place: "middle of the room",
    });
  });
  it("treats a missing or broken place and fields as not set", () => {
    expect(toolFrom("eq-1", {}, undefined)).toEqual({ id: "eq-1", name: "eq-1", status: "available", holderName: null, place: null });
    expect(toolFrom("eq-1", { name: 7, holderName: 3 }, 5).place).toBeNull();
    expect(toolFrom("eq-1", {}, "  ").place).toBeNull();
  });
});

describe("configFrom", () => {
  const env = { GP_FIREBASE_PROJECT_ID: "demo-gp", GP_FIREBASE_API_KEY: "k", GP_AI_EMAIL: "ai@gp.test", GP_AI_PASSWORD: "p" };
  it("fills the defaults", () => {
    const c = configFrom(env);
    expect(c.llm.baseUrl).toBe("http://127.0.0.1:8080");
    expect(c.firebase.authDomain).toBe("demo-gp.firebaseapp.com");
    expect(c.heartbeatMs).toBe(30_000);
    expect(c.emulator).toBeUndefined();
  });
  it("reads the emulator's address and ports", () => {
    expect(configFrom({ ...env, GP_FIREBASE_EMULATOR_HOST: "127.0.0.1" }).emulator).toEqual({ host: "127.0.0.1", firestorePort: 8080, authPort: 9099 });
    expect(configFrom({ ...env, GP_FIREBASE_EMULATOR_HOST: "127.0.0.1", GP_FIRESTORE_EMULATOR_PORT: "8180", GP_AUTH_EMULATOR_PORT: "9199" }).emulator).toEqual({ host: "127.0.0.1", firestorePort: 8180, authPort: 9199 });
    expect(() => configFrom({ ...env, GP_FIREBASE_EMULATOR_HOST: "127.0.0.1", GP_AUTH_EMULATOR_PORT: "x" })).toThrow("whole numbers");
  });
  it("names everything that is missing in one error", () => {
    expect(() => configFrom({})).toThrow(/GP_FIREBASE_PROJECT_ID is not set.*GP_FIREBASE_API_KEY is not set.*GP_AI_EMAIL is not set.*GP_AI_PASSWORD is not set/);
  });
  it("refuses a model server on another machine, a bad URL and bad timings", () => {
    expect(() => configFrom({ ...env, GP_AI_LLM_URL: "http://192.168.1.5:8080" })).toThrow("must be on this machine");
    expect(() => configFrom({ ...env, GP_AI_LLM_URL: "nope" })).toThrow("not a URL");
    expect(() => configFrom({ ...env, GP_AI_LLM_TIMEOUT_MS: "10" })).toThrow("at least 1000");
    expect(() => configFrom({ ...env, GP_AI_HEARTBEAT_MS: "100" })).toThrow("at least 5000");
    expect(() => configFrom({ ...env, GP_AI_LLM_URL: "http://localhost:9000" })).not.toThrow();
  });
});

describe("maintenance checks in the loop", () => {
  const photos: CheckPhotos = { photo: new Uint8Array([0xff, 0xd8, 1]), reference: new Uint8Array([0xff, 0xd8, 2]) };
  const says = (verdict: string, findings: string[] = []) => async (): Promise<ChatAnswer> => ({ text: JSON.stringify({ verdict, findings }), toolCalls: [], finishReason: "stop", promptTokens: 0, completionTokens: 0, ms: 1 });

  it("labels a waiting check once and returns to ready", async () => {
    const s = setup({ checks: { c1: photos }, ask: says("damaged", ["tape on the handle"]) });
    s.service.submitCheck("c1");
    s.service.submitCheck("c1");
    await s.service.idle();
    expect(s.labels).toEqual([{ id: "c1", label: { verdict: "attention", aiSaw: "tape on the handle" } }]);
    expect(s.beats).toEqual(["busy", "ready"]);
    expect(s.asked()).toBe(1);
  });
  it("leaves a check alone that is gone or already labelled", async () => {
    const s = setup({ checks: { c1: null } });
    s.service.submitCheck("c1");
    await s.service.idle();
    expect(s.labels).toEqual([]);
    expect(s.asked()).toBe(0);
    expect(s.log.lines.map((l) => l.kind)).toContain("already-checked");
  });
  it("labels unsure, without asking the model, when the tool has no reference photo", async () => {
    const s = setup({ checks: { c1: { photo: photos.photo, reference: null } } });
    s.service.submitCheck("c1");
    await s.service.idle();
    expect(s.labels).toEqual([{ id: "c1", label: { verdict: "unsure", aiSaw: Notes.noReference } }]);
    expect(s.asked()).toBe(0);
  });
  it("labels unsure when the model fails, never good and never attention", async () => {
    const s = setup({ checks: { c1: photos }, ask: async () => { throw new Error("no answer within 60000 ms"); } });
    s.service.submitCheck("c1");
    await s.service.idle();
    expect(s.labels).toEqual([{ id: "c1", label: { verdict: "unsure", aiSaw: Notes.noAnswer } }]);
  });
  it("keeps going when a label cannot be written", async () => {
    const s = setup({ checks: { c1: photos, c2: photos }, ask: says("good"), failLabel: true });
    s.service.submitCheck("c1");
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.log.lines.map((l) => l.kind)).toContain("check-error");
    expect(s.replies).toHaveLength(1);
  });
  it("takes checks and questions one at a time", async () => {
    const s = setup({ checks: { c1: photos, c2: photos } });
    s.service.submitCheck("c1");
    s.service.submit(q("q1"));
    s.service.submitCheck("c2");
    await s.service.idle();
    expect(s.mostActive()).toBe(1);
    expect(s.labels.map((l) => l.id)).toEqual(["c1", "c2"]);
  });
});

describe("localReference", () => {
  it("reads <folder>/<tool id>.jpg, and nothing for a missing file or an odd id", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const folder = await mkdtemp(join(tmpdir(), "refs-"));
    await writeFile(join(folder, "eq-power-drill.jpg"), new Uint8Array([0xff, 0xd8, 1]));
    expect(await localReference(folder, "eq-power-drill")).toEqual(new Uint8Array([0xff, 0xd8, 1]));
    expect(await localReference(folder, "eq-pipe-wrench")).toBeNull();
    expect(await localReference(folder, "../eq-power-drill")).toBeNull();
  });
});
