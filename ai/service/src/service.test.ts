import { describe, expect, it } from "vitest";
import { Replies, type ToolRecord } from "./answer.ts";
import { configFrom } from "./config.ts";
import { roomFrom, toolFrom } from "./firestore-store.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { parsePlaces, placesFromRoom } from "./places.ts";
import { type Question, type State, createService } from "./service.ts";

const places = parsePlaces({ places: [{ room: "workshop", name: "middle of the room", x: 3, z: 4 }] });
const wrench: ToolRecord = { id: "eq-1", name: "Wrench", status: "available", holderName: null, position: { room: "workshop", x: 3, z: 4, confidence: 1, atMs: 0 } };
const pick = (id: string): ChatAnswer => ({ text: "", toolCalls: [{ name: "where_is", arguments: JSON.stringify({ equipmentId: id }) }], finishReason: "tool_calls", promptTokens: 0, completionTokens: 0, ms: 1 });
const q = (id: string, uid = "u1"): Question => ({ uid, id, text: "Where is the wrench?" });

function setup(options: { ask?: () => Promise<ChatAnswer>; failReply?: boolean; failBeat?: boolean; failTools?: boolean; fromRooms?: boolean; modelUp?: () => Promise<boolean>; answered?: string[] } = {}) {
  const replies: { key: string; text: string }[] = [];
  const beats: State[] = [];
  let asked = 0;
  let active = 0;
  let mostActive = 0;
  const log = memoryLogger();
  const service = createService({
    places: options.fromRooms ? null : places, log, now: () => 0,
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
      async rooms() { return [{ id: "workshop", bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 }, receivers: [{ id: "r1", x: 3, z: 4.2 }] }]; },
      async answered(question) { return (options.answered ?? []).includes(question.id); },
      async reply(question, text) {
        if (options.failReply) throw new Error("permission-denied");
        const key = `${question.uid}/${question.id}`;
        if (replies.some((r) => r.key === key)) return false;
        replies.push({ key, text });
        return true;
      },
      async heartbeat(state) { if (options.failBeat) throw new Error("offline"); beats.push(state); },
    },
  });
  return { service, replies, beats, log, mostActive: () => mostActive, asked: () => asked };
}

describe("service loop", () => {
  it("answers a question once and returns to ready", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies).toEqual([{ key: "u1/q1", text: "The Wrench is in this area: middle of the room. Use the AR view to find the exact spot." }]);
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
  it("builds the place names from the room plan when no places file is given", async () => {
    const s = setup({ fromRooms: true });
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(s.replies[0]?.text).toBe("The Wrench is in this area: middle of the room. Use the AR view to find the exact spot.");
  });
  it("logs how long a question is, never what it says", async () => {
    const s = setup();
    s.service.submit(q("q1"));
    await s.service.idle();
    expect(JSON.stringify(s.log.lines)).not.toContain("Where is the wrench");
    expect(s.log.lines[0]).toMatchObject({ kind: "question", chars: 20 });
  });
});

describe("roomFrom", () => {
  it("reads a room plan and drops broken receivers", () => {
    expect(roomFrom("workshop", { bounds: { minX: 0, maxX: 4, minZ: 0, maxZ: 6 }, receivers: [{ id: "r1", x: 1, z: 2 }, { id: 2, x: 1, z: 2 }, { id: "r3", x: "1", z: 2 }, null] })).toEqual({
      id: "workshop", bounds: { minX: 0, maxX: 4, minZ: 0, maxZ: 6 }, receivers: [{ id: "r1", x: 1, z: 2 }],
    });
    expect(roomFrom("w", { bounds: { minX: 0, maxX: 4, minZ: 0, maxZ: 6 } })?.receivers).toEqual([]);
  });
  it("refuses a room without a usable box", () => {
    expect(roomFrom("w", {})).toBeNull();
    expect(roomFrom("w", { bounds: { minX: 0, maxX: "4", minZ: 0, maxZ: 6 } })).toBeNull();
  });
});

describe("toolFrom", () => {
  it("joins a tool with its position", () => {
    expect(toolFrom("eq-1", { name: " Wrench ", status: "issued", holderName: "Dana" }, { room: "workshop", kind: "tool", x: 1, z: 2, confidence: 0.5 })).toEqual({
      id: "eq-1", name: "Wrench", status: "issued", holderName: "Dana", position: { room: "workshop", x: 1, z: 2, confidence: 0.5, atMs: 0 },
    });
  });
  it("drops a person's position and broken fields", () => {
    expect(toolFrom("eq-1", {}, { room: "workshop", kind: "person", x: 1, z: 2 })).toEqual({ id: "eq-1", name: "eq-1", status: "available", holderName: null, position: null });
    expect(toolFrom("eq-1", { name: 7, holderName: 3 }, { room: "workshop", x: "1", z: 2 }).position).toBeNull();
    expect(toolFrom("eq-1", {}, undefined).position).toBeNull();
    expect(toolFrom("eq-1", {}, { room: "w", x: 1, z: 2 }).position?.confidence).toBe(0);
  });
});

describe("configFrom", () => {
  const env = { GP_FIREBASE_PROJECT_ID: "demo-gp", GP_FIREBASE_API_KEY: "k", GP_AI_EMAIL: "ai@gp.test", GP_AI_PASSWORD: "p" };
  it("fills the defaults", () => {
    const c = configFrom(env);
    expect(c.llm.baseUrl).toBe("http://127.0.0.1:8080");
    expect(c.firebase.authDomain).toBe("demo-gp.firebaseapp.com");
    expect(c.heartbeatMs).toBe(30_000);
    expect(c.placesPath).toBeUndefined();
    expect(configFrom({ ...env, GP_AI_PLACES: "places.json" }).placesPath).toBe("places.json");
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
