import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROFILE, HEARTBEAT_STALE_MS, LEGACY_CONVERSATION, LIVE_STALE_MS, MEMORY_LIMITS, availability, availabilityLabel, byLearned, factProblem, liveStepFor, newestEpisodes,
  profileProblem, questionProblem, thread, toEpisode, toFact, toLive, toMessage, toProfile, toStatus, unanswered, type ChatMessage,
} from "./assistant-model";

const at = (ms: number) => new Date(ms);
// Firestore hands times over as Timestamp objects.
const stamp = (ms: number) => ({ toDate: () => at(ms) });
const msg = (id: string, role: "user" | "assistant", ms: number | null, replyTo: string | null = null): ChatMessage => ({ id, role, text: id, replyTo, createdAt: ms === null ? null : at(ms), conversationId: "main" });

describe("toStatus", () => {
  it("reads a heartbeat", () => {
    expect(toStatus({ state: "busy", model: "qwen", version: "1", updatedAt: stamp(5) })).toEqual({ state: "busy", model: "qwen", updatedAt: at(5) });
  });
  it("refuses a missing document or an unknown state, and survives missing fields", () => {
    expect(toStatus(undefined)).toBeNull();
    expect(toStatus({ state: "sleeping" })).toBeNull();
    expect(toStatus({ state: "ready", model: 7 })).toEqual({ state: "ready", model: "", updatedAt: null });
  });
});

describe("availability", () => {
  const status = (state: "ready" | "busy" | "degraded" | "stopping", updatedAt: Date | null = at(1000)) => ({ state, model: "m", updatedAt });
  it("follows a fresh heartbeat", () => {
    expect(availability(status("ready"), 1000)).toBe("ready");
    expect(availability(status("busy"), 1000)).toBe("busy");
    expect(availability(status("degraded"), 1000)).toBe("degraded");
    expect(toStatus({ state: "degraded" })?.state).toBe("degraded");
  });
  it("is offline without a heartbeat, when stopping, or just past the limit", () => {
    expect(availability(null, 0)).toBe("offline");
    expect(availability(status("stopping"), 1000)).toBe("offline");
    expect(availability(status("ready"), 1000 + HEARTBEAT_STALE_MS)).toBe("ready");
    expect(availability(status("ready"), 1001 + HEARTBEAT_STALE_MS)).toBe("offline");
    expect(availability(status("busy"), 1001 + HEARTBEAT_STALE_MS)).toBe("offline");
  });
  it("counts a heartbeat whose time has not arrived as fresh", () => {
    expect(availability(status("ready", null), 9e12)).toBe("ready");
  });
  it("has a label for each", () => {
    expect((["ready", "busy", "degraded", "offline"] as const).map(availabilityLabel)).toEqual(["Ready", "Answering", "Model not responding", "Not running"]);
  });
});

describe("toMessage", () => {
  it("reads a question and an answer", () => {
    expect(toMessage("q1", { role: "user", text: "Where?", createdAt: stamp(1), conversationId: "c1" })).toEqual({ id: "q1", role: "user", text: "Where?", replyTo: null, createdAt: at(1), conversationId: "c1" });
    expect(toMessage("reply-q1", { role: "assistant", text: "There.", replyTo: "q1" })).toEqual({ id: "reply-q1", role: "assistant", text: "There.", replyTo: "q1", createdAt: null, conversationId: "main" });
  });
  it("puts a message with no (or a broken) conversationId in the earlier chat", () => {
    expect(toMessage("q", { role: "user", text: "x" })?.conversationId).toBe(LEGACY_CONVERSATION);
    expect(toMessage("q", { role: "user", text: "x", conversationId: "" })?.conversationId).toBe(LEGACY_CONVERSATION);
    expect(toMessage("q", { role: "user", text: "x", conversationId: 7 })?.conversationId).toBe(LEGACY_CONVERSATION);
  });
  it("ignores replyTo on a question and broken documents", () => {
    expect(toMessage("q1", { role: "user", text: "Where?", replyTo: "x" })?.replyTo).toBeNull();
    expect(toMessage("a", { role: "system", text: "x" })).toBeNull();
    expect(toMessage("a", { role: "user", text: 5 })).toBeNull();
    expect(toMessage("a", { role: "user", text: "  " })).toBeNull();
    expect(toMessage("a", { role: "assistant", text: "x", replyTo: 3 })?.replyTo).toBeNull();
  });
});

describe("thread", () => {
  it("puts each answer under its question, oldest question first", () => {
    const list = [msg("reply-q2", "assistant", 5, "q2"), msg("q2", "user", 2), msg("reply-q1", "assistant", 9, "q1"), msg("q1", "user", 1)];
    expect(thread(list).map((m) => m.id)).toEqual(["q1", "reply-q1", "q2", "reply-q2"]);
  });
  it("puts a question still being sent last, and breaks ties by id", () => {
    expect(thread([msg("new", "user", null), msg("b", "user", 1), msg("a", "user", 1)]).map((m) => m.id)).toEqual(["a", "b", "new"]);
  });
  it("leaves out an answer without its question", () => {
    expect(thread([msg("reply-gone", "assistant", 1, "gone"), msg("loose", "assistant", 1, null)])).toEqual([]);
  });
});

describe("unanswered", () => {
  it("lists only questions with no answer", () => {
    const list = [msg("q1", "user", 1), msg("reply-q1", "assistant", 2, "q1"), msg("q2", "user", 3)];
    expect(unanswered(list).map((m) => m.id)).toEqual(["q2"]);
    expect(unanswered([])).toEqual([]);
  });
});

describe("questionProblem", () => {
  it("accepts a question up to the limit", () => {
    expect(questionProblem("Where is the wrench?")).toBeNull();
    expect(questionProblem("x".repeat(2000))).toBeNull();
  });
  it("refuses an empty or too long one", () => {
    expect(questionProblem("  \n")).toBe("Type a question first.");
    expect(questionProblem("x".repeat(2001))).toBe("Keep the question under 2000 characters.");
  });
});

describe("memory and settings", () => {
  it("toProfile takes the saved settings, or the defaults with the person's first name", () => {
    expect(toProfile(undefined, "Salem Alharbi")).toEqual({ ...DEFAULT_PROFILE, callMe: "Salem" });
    expect(toProfile({ callMe: "Sal", assistantName: "", style: "brief", length: "loud", language: "ar", about: "Tech.", memoryOn: false })).toEqual({
      ...DEFAULT_PROFILE, callMe: "Sal", style: "brief", language: "ar", about: "Tech.", memoryOn: false,
    });
  });
  it("toFact, toEpisode and toLive refuse records they can't show", () => {
    expect(toFact("f1", { text: "Likes short answers.", source: "you" })).toEqual({ id: "f1", text: "Likes short answers.", source: "you", createdAt: null });
    expect(toFact("f2", { text: "x", source: "other" })?.source).toBe("ai");
    expect(toFact("f3", { text: " " })).toBeNull();
    expect(toEpisode("s1", { summary: "Asked about the drill.", messages: 4 })).toEqual({ id: "s1", summary: "Asked about the drill.", to: null, messages: 4 });
    expect(toEpisode("s2", {})).toBeNull();
    expect(toLive({ replyTo: "q1", step: "" })).toBeNull();
    expect(toLive(undefined)).toBeNull();
  });
  it("liveStepFor shows the step only for that question and only while it is fresh", () => {
    const live = { replyTo: "q1", step: "Looking up the drill", updatedAt: at(1000) };
    expect(liveStepFor("q1", live, 2000)).toBe("Looking up the drill");
    expect(liveStepFor("q2", live, 2000)).toBeNull();
    expect(liveStepFor("q1", live, 1000 + LIVE_STALE_MS + 1)).toBeNull();
    expect(liveStepFor("q1", null, 2000)).toBeNull();
  });
  it("profileProblem and factProblem say what is wrong", () => {
    expect(profileProblem(DEFAULT_PROFILE)).toBeNull();
    expect(profileProblem({ ...DEFAULT_PROFILE, about: "x".repeat(MEMORY_LIMITS.about + 1) })).toMatch(/About you/);
    expect(factProblem("Checks the drill on Sundays.")).toBeNull();
    expect(factProblem("")).toMatch(/Type/);
    expect(factProblem("x".repeat(MEMORY_LIMITS.fact + 1))).toMatch(/under/);
    expect(factProblem("my password is 1234")).toMatch(/passwords/);
  });
  it("orders facts as learned and conversations newest first", () => {
    const f = (id: string, ms: number | null) => ({ id, text: id, source: "ai" as const, createdAt: ms === null ? null : at(ms) });
    expect(byLearned([f("b", 2), f("pending", null), f("a", 1)]).map((x) => x.id)).toEqual(["a", "b", "pending"]);
    const e = (id: string, ms: number) => ({ id, summary: id, to: at(ms), messages: 2 });
    expect(newestEpisodes([e("old", 1), e("new", 3), e("mid", 2)]).map((x) => x.id)).toEqual(["new", "mid", "old"]);
  });
});
