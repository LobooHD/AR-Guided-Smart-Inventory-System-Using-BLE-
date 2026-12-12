import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROFILE, LIVE_STALE_MS, MEMORY_LIMITS, factProblem, liveStepFor, newestEpisodes, byLearned, profileProblem, thread, unanswered, toEpisode, toLive, toProfile, toStatus,
  STYLE_LABELS, LENGTH_LABELS, LANGUAGE_LABELS, type ChatMessage,
} from "./assistant-model";

const at = (ms: number) => new Date(ms);
const m = (id: string, role: "user" | "assistant", ms: number | null, replyTo: string | null = null): ChatMessage => ({ id, role, text: id, replyTo, createdAt: ms === null ? null : at(ms), conversationId: "main" });

describe("memory switch and defaults (gaps found by mutation testing)", () => {
  it("memory is ON by default and for a saved profile without the field; only an explicit false turns it off (L106/L148)", () => {
    expect(DEFAULT_PROFILE.memoryOn).toBe(true);
    expect(toProfile(undefined).memoryOn).toBe(true);
    expect(toProfile({}).memoryOn).toBe(true);
    expect(toProfile({ memoryOn: true }).memoryOn).toBe(true);
    expect(toProfile({ memoryOn: false }).memoryOn).toBe(false);
    expect(toProfile({ memoryOn: "no" }).memoryOn).toBe(true);
  });
  it("defaults are the documented ones (L106)", () => {
    expect(DEFAULT_PROFILE).toEqual({ callMe: "", assistantName: "Shelfinder", style: "friendly", length: "normal", language: "auto", about: "", memoryOn: true });
  });
  it("with no saved settings, the person is called by their first name, cut to the limit (L139)", () => {
    expect(toProfile(undefined, "  Salem Al Harbi ").callMe).toBe("Salem");
    expect(toProfile(undefined, "Salem\tAl").callMe).toBe("Salem");
    expect(toProfile(undefined, "").callMe).toBe("");
    expect(toProfile(undefined, "x".repeat(60)).callMe).toBe("x".repeat(MEMORY_LIMITS.callMe));
  });
  it("saved text fields are cut to their limits and non-strings become empty (L140)", () => {
    const p = toProfile({ callMe: "c".repeat(99), assistantName: "n".repeat(99), about: "a".repeat(999) });
    expect([p.callMe.length, p.assistantName.length, p.about.length]).toEqual([MEMORY_LIMITS.callMe, MEMORY_LIMITS.assistantName, MEMORY_LIMITS.about]);
    expect(toProfile({ callMe: 5, about: {} })).toMatchObject({ callMe: "", about: "" });
    expect(toProfile({ assistantName: "" }).assistantName).toBe("Shelfinder");
  });
  it("every allowed style, length and language is kept, anything else falls back (L145)", () => {
    for (const s of ["friendly", "professional", "brief"]) expect(toProfile({ style: s }).style).toBe(s);
    for (const l of ["short", "normal", "detailed"]) expect(toProfile({ length: l }).length).toBe(l);
    for (const l of ["auto", "en", "ar"]) expect(toProfile({ language: l }).language).toBe(l);
    expect(toProfile({ style: "rude", length: "huge", language: "fr" })).toMatchObject({ style: "friendly", length: "normal", language: "auto" });
    expect(Object.keys(STYLE_LABELS)).toEqual(["friendly", "professional", "brief"]);
    expect(Object.keys(LENGTH_LABELS)).toEqual(["short", "normal", "detailed"]);
    expect(Object.keys(LANGUAGE_LABELS)).toEqual(["auto", "en", "ar"]);
  });
  it("toStatus accepts every real state, including degraded and stopping (L33)", () => {
    for (const s of ["ready", "busy", "degraded", "stopping"]) expect(toStatus({ state: s })?.state).toBe(s);
    expect(toStatus({ state: 5 })).toBeNull();
  });
});

describe("what the page shows as live or as a problem", () => {
  it("a live step goes stale only after more than LIVE_STALE_MS (L170)", () => {
    const live = { replyTo: "q1", step: "Thinking", updatedAt: at(1000) };
    expect(liveStepFor("q1", live, 1000 + LIVE_STALE_MS)).toBe("Thinking");
    expect(liveStepFor("q1", live, 1000 + LIVE_STALE_MS + 1)).toBeNull();
    expect(liveStepFor("q1", live, 1000)).toBe("Thinking");
    expect(liveStepFor("q1", { ...live, updatedAt: null }, 9e12)).toBe("Thinking"); // a write still pending counts as fresh
    expect(liveStepFor("q2", live, 1000)).toBeNull();
    expect(liveStepFor("q1", null, 1000)).toBeNull();
  });
  it("toLive needs a string replyTo and a non-blank string step (L163)", () => {
    expect(toLive({ replyTo: "q1", step: "Thinking" })).toMatchObject({ replyTo: "q1", step: "Thinking" });
    expect(toLive({ step: "Thinking" })).toBeNull();
    expect(toLive({ replyTo: 5, step: "Thinking" })).toBeNull();
    expect(toLive({ replyTo: "q1" })).toBeNull();
    expect(toLive({ replyTo: "q1", step: 7 })).toBeNull();
    expect(toLive({ replyTo: "q1", step: "   " })).toBeNull();
    expect(toLive({ replyTo: "q1", step: "" })).toBeNull();
    expect(toLive(undefined)).toBeNull();
  });
  it("profileProblem allows exactly the limit and refuses one more (L176-178)", () => {
    const ok = { ...DEFAULT_PROFILE, callMe: "c".repeat(MEMORY_LIMITS.callMe), assistantName: "n".repeat(MEMORY_LIMITS.assistantName), about: "a".repeat(MEMORY_LIMITS.about) };
    expect(profileProblem(ok)).toBeNull();
    expect(profileProblem({ ...ok, callMe: ok.callMe + "c" })).toMatch(/name under 40/);
    expect(profileProblem({ ...ok, assistantName: ok.assistantName + "n" })).toMatch(/assistant's name under 30/);
    expect(profileProblem({ ...ok, about: ok.about + "a" })).toMatch(/About you/);
  });
  it("factProblem: blank, exactly-limit, over-limit, and every secret word (L183, L186-187)", () => {
    expect(factProblem("   ")).toMatch(/Type something/);
    expect(factProblem("x".repeat(MEMORY_LIMITS.fact))).toBeNull();
    expect(factProblem("x".repeat(MEMORY_LIMITS.fact + 1))).toMatch(/under 200/);
    for (const s of ["my password is x", "the passcode", "my pin", "otp 123", "a secret", "my token", "my api key", "my api-key", "my apikey", "credit card 4111", "كلمة السر", "كلمة مرور"]) expect(factProblem(s), s).toMatch(/passwords or codes/);
    expect(factProblem("I like pinewood")).toBeNull();
    expect(factProblem("Likes the morning shift")).toBeNull();
  });
});

describe("ordering and unanswered", () => {
  it("thread: an answer is attached by replyTo even if it arrives before its question; unsent questions go last; answers without questions vanish (L62-63)", () => {
    const msgs = [m("a2", "assistant", 5, "q2"), m("q2", "user", 3), m("q1", "user", 1), m("a1", "assistant", 2, "q1"), m("q3", "user", null), m("orphan", "assistant", 9, "gone"), m("user-with-replyTo", "user", 4, "q1")];
    expect(thread(msgs).map((x) => x.id)).toEqual(["q1", "a1", "q2", "a2", "user-with-replyTo", "q3"]);
  });
  it("thread: a user message's replyTo never counts as an answer (L62)", () => {
    const msgs = [m("q1", "user", 1), { ...m("q2", "user", 2, "q1") }];
    expect(thread(msgs).map((x) => x.id)).toEqual(["q1", "q2"]);
  });
  it("thread: two unsent questions are ordered by id, and a null time is last not first (L63)", () => {
    expect(thread([m("b", "user", null), m("a", "user", null), m("c", "user", 5)]).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
  it("unanswered counts only questions with no assistant reply; a user message with a replyTo does not answer (L73)", () => {
    expect(unanswered([m("q1", "user", 1), m("q2", "user", 2), m("a1", "assistant", 3, "q1")]).map((x) => x.id)).toEqual(["q2"]);
    expect(unanswered([m("q1", "user", 1), m("q2", "user", 2, "q1")]).map((x) => x.id)).toEqual(["q1", "q2"]);
  });
  it("byLearned: facts still being saved go last, ties by id (L194-195)", () => {
    const f = (id: string, ms: number | null) => ({ id, text: id, source: "ai" as const, createdAt: ms === null ? null : at(ms) });
    expect(byLearned([f("pending", null), f("b", 1), f("a", 1), f("old", 0)]).map((x) => x.id)).toEqual(["old", "a", "b", "pending"]);
    expect(byLearned([f("z", null), f("y", null)]).map((x) => x.id)).toEqual(["y", "z"]);
  });
  it("newestEpisodes: newest first, an episode without a time goes last (L200)", () => {
    const e = (id: string, ms: number | null) => ({ id, summary: id, to: ms === null ? null : at(ms), messages: 1 });
    expect(newestEpisodes([e("none", null), e("old", 1), e("new", 9)]).map((x) => x.id)).toEqual(["new", "old", "none"]);
  });
  it("toEpisode: a blank or missing summary is dropped; message count defaults to 0 (L158-159)", () => {
    expect(toEpisode("e", { summary: "  " })).toBeNull();
    expect(toEpisode("e", {})).toBeNull();
    expect(toEpisode("e", { summary: 4 })).toBeNull();
    expect(toEpisode("e", { summary: "s" })).toMatchObject({ summary: "s", messages: 0 });
    expect(toEpisode("e", { summary: "s", messages: 4 })).toMatchObject({ messages: 4 });
    expect(toEpisode("e", { summary: "s", messages: "4" })).toMatchObject({ messages: 0 });
  });
});
