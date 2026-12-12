import { describe, expect, it } from "vitest";
import { type ToolRecord, choiceFrom, smallTalkFrom, MaxSmallTalk } from "./answer.ts";
import type { ChatAnswer } from "./llm.ts";

const tools: ToolRecord[] = [
  { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "back corner" },
  { id: "eq-tw", name: "Torque Wrench", status: "issued", holderName: "Dana Saleh", place: "cabinet B" },
  { id: "x1", name: "Go", status: "available", holderName: null, place: null },
];
const ans = (text: string, toolCalls: ChatAnswer["toolCalls"] = []): ChatAnswer => ({ text, toolCalls, finishReason: "stop", promptTokens: 0, completionTokens: 0, ms: 1 });

describe("smallTalkFrom: small talk must never mention a tool or a place", () => {
  it("passes plain chat", () => {
    expect(smallTalkFrom("Hello! How can I help?", tools)).toBe("Hello! How can I help?");
    expect(smallTalkFrom("<think>x</think>  Hi there!  ", tools)).toBe("Hi there!");
    expect(smallTalkFrom("<think>x</think>", tools)).toBeNull();
  });
  it("refuses empty, 'none', and over-long replies (exact limit passes)", () => {
    expect(smallTalkFrom("   ", tools)).toBeNull();
    expect(smallTalkFrom("none", tools)).toBeNull();
    expect(smallTalkFrom("None.", tools)).toBeNull();
    expect(smallTalkFrom("None of that is clear to me.", tools)).toBe("None of that is clear to me.");
    expect(smallTalkFrom("There is none.", tools)).toBe("There is none.");
    expect(smallTalkFrom("a".repeat(MaxSmallTalk), tools)).toBe("a".repeat(MaxSmallTalk));
    expect(smallTalkFrom("a".repeat(MaxSmallTalk + 1), tools)).toBeNull();
  });
  it("refuses a full tool name, a place name, or an id (case-insensitive)", () => {
    expect(smallTalkFrom("Ask about the torque wrench.", tools)).toBeNull();
    expect(smallTalkFrom("Try the BACK CORNER.", tools)).toBeNull();
    expect(smallTalkFrom("See cabinet b.", tools)).toBeNull();
    expect(smallTalkFrom("Look at eq-tw please.", tools)).toBeNull();
  });
  it("refuses a telling word of a name or place, plural or not, but not words shared with CommonWords", () => {
    expect(smallTalkFrom("I like drills.", tools)).toBeNull();
    expect(smallTalkFrom("I like a drill.", tools)).toBeNull();
    expect(smallTalkFrom("Wrenches are fun.", tools)).toBeNull();
    expect(smallTalkFrom("Which corner?", tools)).toBeNull();
    expect(smallTalkFrom("Portable things are nice with a small tool.", tools)).toBe("Portable things are nice with a small tool.");
  });
  it("a name of fewer than 3 characters does not block the reply", () => {
    expect(smallTalkFrom("Go ahead and ask me anything.", [tools[2] as ToolRecord])).toBe("Go ahead and ask me anything.");
  });
  it("refuses location words even when no tool is named", () => {
    for (const t of ["It is located nearby.", "Items are stored safely.", "Check the shelf.", "Open the cabinet.", "It was issued to him."]) expect(smallTalkFrom(t, [])).toBeNull();
  });
  it("choiceFrom: which_tool needs 2 to 8 known, distinct tools", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Clamp ${i}`, status: "available" as const, holderName: null, place: null }));
    const pickN = (n: number) => choiceFrom(ans("", [{ name: "which_tool", arguments: JSON.stringify({ equipmentIds: many.slice(0, n).map((t) => t.id) }) }]), many).kind;
    expect(pickN(1)).not.toBe("which");
    expect(pickN(2)).toBe("which");
    expect(pickN(8)).toBe("which");
    expect(pickN(9)).not.toBe("which");
    expect(choiceFrom(ans("", [{ name: "which_tool", arguments: JSON.stringify({ equipmentIds: ["t0", "t0"] }) }]), many).kind).not.toBe("which");
    expect(choiceFrom(ans("", [{ name: "which_tool", arguments: JSON.stringify({ equipmentIds: ["t0", "nope"] }) }]), many).kind).not.toBe("which");
    expect(choiceFrom(ans("", [{ name: "which_tool", arguments: "{" }]), many).kind).not.toBe("which");
  });
});
