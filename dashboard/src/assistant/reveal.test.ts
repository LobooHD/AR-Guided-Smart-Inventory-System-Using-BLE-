import { describe, expect, it } from "vitest";
import { REVEAL, revealPlan, splitWords, wordsShown } from "./reveal";

const live = { fresh: true, reducedMotion: false };

describe("revealPlan", () => {
  it("shows a short new reply at about 32 ms a word", () => {
    expect(revealPlan(20, live)).toEqual({ msPerWord: 32, totalMs: 640 });
  });
  it("speeds up so it never takes longer than 1.5 s", () => {
    const plan = revealPlan(300, live);
    expect(plan?.msPerWord).toBe(5);
    expect(plan?.totalMs).toBe(REVEAL.maxMs);
    expect(revealPlan(REVEAL.maxWords, live)?.totalMs).toBeCloseTo(REVEAL.maxMs);
  });
  it("shows at once: history, a long reply, one word, or reduced motion", () => {
    expect(revealPlan(20, { fresh: false, reducedMotion: false })).toBeNull();
    expect(revealPlan(REVEAL.maxWords + 1, live)).toBeNull();
    expect(revealPlan(1, live)).toBeNull();
    expect(revealPlan(0, live)).toBeNull();
    expect(revealPlan(20, { fresh: true, reducedMotion: true })).toBeNull();
  });
});

describe("wordsShown", () => {
  const plan = { msPerWord: 30, totalMs: 300 };
  it("starts with the first word, adds one per step, and stops at the end", () => {
    expect(wordsShown(-5, plan, 10)).toBe(0);
    expect(wordsShown(0, plan, 10)).toBe(1);
    expect(wordsShown(29, plan, 10)).toBe(1);
    expect(wordsShown(30, plan, 10)).toBe(2);
    expect(wordsShown(10_000, plan, 10)).toBe(10);
  });
});

describe("splitWords", () => {
  it("keeps the spaces, so the words join back into the text", () => {
    const text = "  Where is\nthe  drill?  وين المثقاب ";
    expect(splitWords(text).join("")).toBe(text);
    expect(splitWords("a b")).toEqual(["a ", "b"]);
    expect(splitWords("")).toEqual([]);
  });
});
