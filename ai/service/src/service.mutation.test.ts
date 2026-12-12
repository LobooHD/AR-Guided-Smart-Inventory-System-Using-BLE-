import { describe, expect, it } from "vitest";
import { DefaultProfile, type Fact, type Profile } from "./agent.ts";
import type { ToolRecord } from "./answer.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { type NewEpisode, type State, type Store, createService } from "./service.ts";

const wrench: ToolRecord = { id: "eq-1", name: "Wrench", status: "available", holderName: null, place: "middle of the room" };
const min = 60_000;
const answer = (text: string): ChatAnswer => ({ text, toolCalls: [], finishReason: "stop", promptTokens: 0, completionTokens: 0, ms: 1 });
const history = [
  { role: "user" as const, text: "where's the wrench", id: "m1", at: 10 * min },
  { role: "assistant" as const, text: "middle of the room", id: "reply-m1", at: 11 * min },
];
const summary = answer(JSON.stringify({ summary: "The user asked where the wrench is.", facts: ["Works the Sunday shift.", "Prefers short answers.", "Likes tea."] }));

function make(o: { answers: ChatAnswer[]; reply?: boolean; episodeExists?: boolean; noAddEpisode?: boolean; memory?: () => Promise<{ facts: Fact[]; episodes: [] }>; remember?: (t: string) => Promise<string | null>; modelUp?: () => Promise<boolean>; profile?: Profile }) {
  const replies: string[] = []; const episodes: NewEpisode[] = []; const remembered: string[] = []; const beats: State[] = [];
  const log = memoryLogger(); const answers = [...o.answers];
  const store: Store = {
    async tools() { return [wrench]; }, async answered() { return false; },
    async reply(_q, t) { replies.push(t); return o.reply ?? true; },
    async heartbeat(s) { beats.push(s); }, async check() { return null; }, async label() {},
    async history() { return history; }, async profile() { return o.profile ?? DefaultProfile; },
    async memory() { return o.memory ? o.memory() : { facts: [], episodes: [] }; },
    async remember(_u, t) { remembered.push(t); return o.remember ? o.remember(t) : `f${remembered.length}`; },
    async forget() { return true; }, async checks() { return []; }, async activity() {},
    ...(o.noAddEpisode ? {} : { async addEpisode(_u: string, e: NewEpisode) { if (o.episodeExists) return false; episodes.push(e); return true; } }),
  };
  const service = createService({ store, log, now: () => 200 * min, modelUp: o.modelUp ?? (async () => true), ask: async () => answers.shift() ?? answer("(none)"), timeZone: "UTC" });
  return { service, replies, episodes, remembered, beats, log };
}
const ask = async (s: ReturnType<typeof make>, at: number | undefined = 200 * min) => { s.service.submit({ uid: "u1", id: "q2", text: "hi again", ...(at === undefined ? {} : { at }) }); await s.service.idle(); };

describe("service gaps found by mutation testing", () => {
  it("uses the clock when a question carries no timestamp (L112)", async () => {
    const s = make({ answers: [answer("Welcome back!"), summary] });
    await ask(s, undefined);
    expect(s.episodes).toHaveLength(1);
  });
  it("keeps no episode when the reply was not written (already answered by someone else) (L112)", async () => {
    const s = make({ answers: [answer("Welcome back!"), summary], reply: false });
    await ask(s);
    expect(s.episodes).toEqual([]);
    expect(s.log.lines.map((l) => l.kind)).toContain("already-answered");
  });
  it("a store without addEpisode answers normally and logs no error (L114/L151)", async () => {
    const s = make({ answers: [answer("Welcome back!"), summary], noAddEpisode: true });
    await ask(s);
    expect(s.replies).toEqual(["Welcome back!"]);
    expect(s.remembered).toEqual([]);
    expect(s.log.lines.map((l) => l.kind)).not.toContain("episode-error");
  });
  it("an episode that already exists adds no facts again (L156)", async () => {
    const s = make({ answers: [answer("Welcome back!"), summary], episodeExists: true });
    await ask(s);
    expect(s.remembered).toEqual([]);
    expect(s.log.lines.map((l) => l.kind)).toContain("episode-exists");
  });
  it("facts already in memory are not saved again, and a memory read failure falls back to the known facts (L149)", async () => {
    const dup: Fact = { id: "f9", text: "Works the Sunday shift.", source: "ai" };
    const s = make({ answers: [answer("Welcome back!"), summary], memory: async () => ({ facts: [dup], episodes: [] }) });
    await ask(s);
    expect(s.remembered).not.toContain("Works the Sunday shift.");
    const failing = make({ answers: [answer("Welcome back!"), summary], memory: async () => { throw new Error("offline"); } });
    await ask(failing);
    expect(failing.episodes).toHaveLength(1);
  });
  it("a failing remember does not stop the other facts, and the log counts only the saved ones (L156)", async () => {
    const s = make({ answers: [answer("Welcome back!"), summary], remember: async (t) => { if (/Sunday/.test(t)) throw new Error("x"); return t.startsWith("Likes") ? null : "id"; } });
    await ask(s);
    expect(s.remembered.length).toBeGreaterThanOrEqual(2);
    const line = s.log.lines.find((l) => l.kind === "episode") as unknown as { facts?: number } | undefined;
    expect(line?.facts).toBe(1);
  });
  it("an unreadable summary keeps no episode and the answer still stands (L151)", async () => {
    const s = make({ answers: [answer("Welcome back!"), answer("not json")] });
    await ask(s);
    expect(s.replies).toEqual(["Welcome back!"]);
    expect(s.episodes).toEqual([]);
  });
  it("a model that throws is reported as degraded, once (L81)", async () => {
    const s = make({ answers: [answer("Hi!")], modelUp: async () => { throw new Error("down"); } });
    await ask(s);
    expect(s.beats.at(-1)).toBe("degraded");
    expect(s.log.lines.filter((l) => l.kind === "model-down")).toHaveLength(1);
  });
  it("submitting the same question or check twice logs and queues it once (L69/L192/L198)", async () => {
    const s = make({ answers: [answer("Hi!"), answer("Hi!")] });
    s.service.submit({ uid: "u1", id: "q9", text: "hello", at: 200 * min });
    s.service.submit({ uid: "u1", id: "q9", text: "hello", at: 200 * min });
    s.service.submitCheck("c1"); s.service.submitCheck("c1");
    await s.service.idle();
    const kinds = s.log.lines.map((l) => l.kind);
    expect(kinds.filter((k) => k === "question")).toHaveLength(1);
    expect(kinds.filter((k) => k === "check")).toHaveLength(1);
    expect(s.replies).toHaveLength(1);
  });
});
