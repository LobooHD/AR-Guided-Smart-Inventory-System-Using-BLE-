import { describe, expect, it } from "vitest";
import { LIVE_STALE_MS, type ChatMessage } from "./assistant-model";
import {
  LEGACY_TITLE, NEW_CHAT_TITLE, QUESTION_EXPIRES_MS, TIME_GAP_MS, TITLE_CUT, conversations, dayGroup, enterSends, exactTime, greeting, greetingFor, groupByDay,
  makeTitle, needsTimeLine, placeholderFor, questionFor, suggestionsFor, textDirection, timeLineLabel, titleProblem, toConversation, waitState, type ConversationDoc,
} from "./chat-model";

const at = (ms: number) => new Date(ms);
const stamp = (ms: number) => ({ toDate: () => at(ms) });
const q = (id: string, cid: string, ms: number | null, text = id): ChatMessage => ({ id, role: "user", text, replyTo: null, createdAt: ms === null ? null : at(ms), conversationId: cid });
const a = (question: string, cid: string, ms: number | null): ChatMessage => ({ id: `reply-${question}`, role: "assistant", text: "answer", replyTo: question, createdAt: ms === null ? null : at(ms), conversationId: cid });
const chat = (id: string, title: string, updated: number | null): ConversationDoc => ({ id, title, createdAt: at(0), updatedAt: updated === null ? null : at(updated) });

describe("toConversation", () => {
  it("reads a chat document and trims its title", () => {
    expect(toConversation("c1", { title: "  Drill  ", createdAt: stamp(1), updatedAt: stamp(2) })).toEqual({ id: "c1", title: "Drill", createdAt: at(1), updatedAt: at(2) });
  });
  it("refuses one without a usable title, and cuts a long one to 80", () => {
    expect(toConversation("c", {})).toBeNull();
    expect(toConversation("c", { title: "  " })).toBeNull();
    expect(toConversation("c", { title: 4 })).toBeNull();
    expect(toConversation("c", { title: "x".repeat(90) })?.title).toHaveLength(80);
    expect(toConversation("c", { title: "t" })).toMatchObject({ createdAt: null, updatedAt: null });
  });
});

describe("makeTitle", () => {
  it("keeps a short question as it is, on one line", () => {
    expect(makeTitle("Where is the drill?")).toBe("Where is the drill?");
    expect(makeTitle("  Where is\n\nthe   drill?  ")).toBe("Where is the drill?");
    expect(makeTitle("x".repeat(TITLE_CUT))).toBe("x".repeat(TITLE_CUT));
  });
  it("cuts a long one at the last word that fits and adds an ellipsis", () => {
    const long = "Which of the tools in the workshop need maintenance this week, and who had them last?";
    const title = makeTitle(long);
    expect(title).toBe("Which of the tools in the workshop need maintenance this…");
    expect(Array.from(title).length).toBeLessThanOrEqual(TITLE_CUT + 1);
  });
  it("drops punctuation left at the cut", () => {
    expect(makeTitle(`${"a".repeat(50)} bcdefgh, ijklmnopqrstu`)).toBe(`${"a".repeat(50)} bcdefgh…`);
  });
  it("hard-cuts one very long word, without splitting an emoji or Arabic letter pair", () => {
    expect(makeTitle("y".repeat(100))).toBe(`${"y".repeat(TITLE_CUT)}…`);
    const emoji = "🔧".repeat(70);
    expect(makeTitle(emoji)).toBe(`${"🔧".repeat(TITLE_CUT)}…`);
  });
  it("works for Arabic and never returns an empty title", () => {
    expect(makeTitle("وين المثقاب؟")).toBe("وين المثقاب؟");
    expect(makeTitle("   ")).toBe(NEW_CHAT_TITLE);
  });
});

describe("titleProblem", () => {
  it("needs 1 to 80 characters", () => {
    expect(titleProblem("Drill")).toBeNull();
    expect(titleProblem("x".repeat(80))).toBeNull();
    expect(titleProblem(" ")).toMatch(/name/);
    expect(titleProblem("x".repeat(81))).toMatch(/under 80/);
  });
});

describe("conversations", () => {
  it("groups messages by chat, each in reading order, with its waiting questions", () => {
    const msgs = [q("q2", "c1", 30), a("q1", "c1", 20), q("q1", "c1", 10), q("q3", "c2", 15)];
    const list = conversations([chat("c1", "Drill", 10), chat("c2", "Saw", 15)], msgs);
    const c1 = list.find((c) => c.id === "c1");
    expect(c1?.messages.map((m) => m.id)).toEqual(["q1", "reply-q1", "q2"]);
    expect(c1?.waiting.map((m) => m.id)).toEqual(["q2"]);
    expect(list.find((c) => c.id === "c2")?.waiting.map((m) => m.id)).toEqual(["q3"]);
  });
  it("shows messages without a chat as the read-and-continue earlier chat", () => {
    const list = conversations([], [q("old", "main", 1), a("old", "main", 2), q("new", "main", 3)]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "main", title: LEGACY_TITLE, legacy: true });
    expect(list[0]?.messages.map((m) => m.id)).toEqual(["old", "reply-old", "new"]);
  });
  it("orders chats by their latest activity, the document's or a message's, a pending write first", () => {
    const list = conversations(
      [chat("old-doc-new-msg", "A", 1), chat("recent", "B", 50), chat("pending", "C", null)],
      [q("m1", "old-doc-new-msg", 100), q("m0", "main", 20)],
    );
    expect(list.map((c) => c.id)).toEqual(["pending", "old-doc-new-msg", "recent", "main"]);
    expect(list[0]?.lastAt).toBeNull();
    expect(list[1]?.lastAt).toEqual(at(100));
  });
  it("lists a chat whose document hasn't arrived, named from its first question", () => {
    const list = conversations([], [q("q1", "c9", null, "Where is the Portable Power Drill?")]);
    expect(list[0]).toMatchObject({ id: "c9", title: "Where is the Portable Power Drill?", legacy: false, lastAt: null });
  });
  it("leaves out replies left over from a deleted chat, and keeps an empty saved chat", () => {
    const list = conversations([chat("empty", "Nothing loaded", 5)], [a("gone", "deleted", 9)]);
    expect(list.map((c) => c.id)).toEqual(["empty"]);
    expect(list[0]?.messages).toEqual([]);
  });
  it("ignores a duplicate document and breaks ties by id", () => {
    const list = conversations([chat("b", "B", 5), chat("a", "A", 5), chat("b", "B again", 5)], []);
    expect(list.map((c) => c.title)).toEqual(["A", "B"]);
  });
});

describe("day groups", () => {
  const now = new Date(2026, 11, 12, 15, 0);
  it("puts a chat under Today, Yesterday, Previous 7 days or Older by calendar day", () => {
    expect(dayGroup(new Date(2026, 11, 12, 0, 1), now)).toBe("Today");
    expect(dayGroup(null, now)).toBe("Today");
    expect(dayGroup(new Date(2026, 11, 13, 9), now)).toBe("Today");
    expect(dayGroup(new Date(2026, 11, 11, 23, 59), now)).toBe("Yesterday");
    expect(dayGroup(new Date(2026, 11, 10, 1), now)).toBe("Previous 7 days");
    expect(dayGroup(new Date(2026, 11, 5, 1), now)).toBe("Previous 7 days");
    expect(dayGroup(new Date(2026, 11, 4, 23), now)).toBe("Older");
  });
  it("counts days across a daylight-saving change as whole days", () => {
    expect(dayGroup(new Date(2026, 2, 28, 12), new Date(2026, 2, 29, 12))).toBe("Yesterday");
  });
  it("groupByDay keeps the order and leaves out empty headings", () => {
    const list = conversations([chat("t", "T", now.getTime()), chat("o", "O", new Date(2026, 0, 1).getTime()), chat("y", "Y", new Date(2026, 11, 11, 8).getTime())], []);
    expect(groupByDay(list, now).map((g) => [g.label, g.items.map((c) => c.id)])).toEqual([["Today", ["t"]], ["Yesterday", ["y"]], ["Older", ["o"]]]);
    expect(groupByDay([], now)).toEqual([]);
  });
});

describe("waitState and questionFor", () => {
  const question = q("q1", "c1", 1000);
  it("shows the assistant's step for this question while it is fresh", () => {
    expect(waitState(question, { replyTo: "q1", step: "Looking up the drill", updatedAt: at(1500) }, 2000)).toEqual({ kind: "step", text: "Looking up the drill" });
    expect(waitState(question, { replyTo: "other", step: "Looking", updatedAt: at(1500) }, 2000)).toEqual({ kind: "waiting" });
    expect(waitState(question, { replyTo: "q1", step: "Looking", updatedAt: at(1500) }, 1500 + LIVE_STALE_MS + 1)).toEqual({ kind: "waiting" });
  });
  it("says the question expired only after the service stops trying", () => {
    expect(waitState(question, null, 1000 + QUESTION_EXPIRES_MS)).toEqual({ kind: "waiting" });
    expect(waitState(question, null, 1001 + QUESTION_EXPIRES_MS)).toEqual({ kind: "expired" });
    expect(waitState(q("pending", "c1", null), null, 9e12)).toEqual({ kind: "waiting" });
  });
  it("finds the question a reply answered", () => {
    const msgs = [q("q1", "c1", 1), a("q1", "c1", 2)];
    expect(questionFor(msgs[1] as ChatMessage, msgs)?.id).toBe("q1");
    expect(questionFor(a("gone", "c1", 2), msgs)).toBeNull();
  });
});

describe("the empty chat", () => {
  it("greets by time of day", () => {
    expect([4, 5, 11, 12, 17, 18, 23].map(greeting)).toEqual(["Good evening", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening", "Good evening"]);
  });
  it("uses the name the person chose, else their first name, else none", () => {
    const afternoon = new Date(2026, 11, 12, 14);
    expect(greetingFor("Sal", "Salem Alharbi", afternoon)).toBe("Good afternoon, Sal");
    expect(greetingFor(" ", "Salem Alharbi", afternoon)).toBe("Good afternoon, Salem");
    expect(greetingFor("", "", afternoon)).toBe("Good afternoon");
  });
  it("suggests three questions that fit the role", () => {
    expect(suggestionsFor("technician")).toEqual(["Where's the drill?", "What needs repair?", "Which checks need my review?"]);
    expect(suggestionsFor("admin")).toEqual(suggestionsFor("technician"));
    expect(suggestionsFor("employee")).toHaveLength(3);
    expect(suggestionsFor("employee")).not.toContain("Which checks need my review?");
  });
  it("keeps the box's hint short, as a reply in an open chat, and says when offline", () => {
    expect(placeholderFor(true, "Shelfinder")).toBe("Ask about a tool");
    expect(placeholderFor(false, "Rafiq")).toBe("Reply to Rafiq…");
    expect(placeholderFor(false, "Rafiq", false)).toBe("You're offline. It'll send when you're back.");
    expect(placeholderFor(true, "Rafiq").length).toBeLessThanOrEqual(30);
  });
});

describe("time lines between messages", () => {
  const now = new Date(2026, 11, 12, 17, 30);
  it("goes above the first message", () => {
    expect(needsTimeLine(undefined, new Date(2026, 11, 12, 9), now)).toBe(true);
  });
  it("goes above a message only after a pause of over 30 minutes", () => {
    const first = new Date(2026, 11, 12, 9, 0);
    expect(needsTimeLine(first, new Date(first.getTime() + TIME_GAP_MS), now)).toBe(false);
    expect(needsTimeLine(first, new Date(first.getTime() + TIME_GAP_MS + 1000), now)).toBe(true);
  });
  it("goes above the first message of a new day, however short the pause", () => {
    expect(needsTimeLine(new Date(2026, 11, 11, 23, 55), new Date(2026, 11, 12, 0, 5), now)).toBe(true);
  });
  it("counts a time still on its way as now", () => {
    expect(needsTimeLine(new Date(2026, 11, 12, 17, 20), null, now)).toBe(false);
    expect(needsTimeLine(null, null, now)).toBe(false);
    expect(needsTimeLine(new Date(2026, 11, 12, 9), null, now)).toBe(true);
  });
  it("is labelled by day and 24-hour time", () => {
    expect(timeLineLabel(new Date(2026, 11, 12, 17, 19), now)).toBe("Today, 17:19");
    expect(timeLineLabel(new Date(2026, 11, 11, 9, 5), now)).toBe("Yesterday, 09:05");
    expect(timeLineLabel(new Date(2026, 11, 2, 17, 19), now)).toBe("2 Dec, 17:19");
    expect(timeLineLabel(new Date(2025, 11, 2, 17, 19), now)).toBe("2 Dec 2025, 17:19");
    expect(timeLineLabel(null, now)).toBe("Today, 17:30");
  });
  it("gives the exact time for the tooltip", () => {
    expect(exactTime(new Date(2026, 11, 12, 17, 19))).toMatch(/12 Dec 2026.*17:19/);
    expect(exactTime(null)).toBe("Sending…");
  });
});

describe("Enter in the question box", () => {
  const key = (over: Partial<{ key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) => ({ key: "Enter", shiftKey: false, isComposing: false, keyCode: 13, ...over });
  it("sends on Enter", () => {
    expect(enterSends(key(), false)).toBe(true);
  });
  it("adds a line on Shift+Enter, and ignores other keys", () => {
    expect(enterSends(key({ shiftKey: true }), false)).toBe(false);
    expect(enterSends(key({ key: "a", keyCode: 65 }), false)).toBe(false);
  });
  it("never sends while an input method is composing (Arabic, Japanese…)", () => {
    expect(enterSends(key({ isComposing: true }), false)).toBe(false);
    expect(enterSends(key(), true)).toBe(false);
    // Safari: the Enter that ends a composition.
    expect(enterSends(key({ keyCode: 229 }), false)).toBe(false);
  });
});

describe("textDirection", () => {
  it("reads an Arabic reply right to left, so its Copy/Retry row starts on the right", () => {
    expect(textDirection("المفتاح موجود في الورشة")).toBe("rtl");
    expect(textDirection("**١٢** - المفتاح في الورشة")).toBe("rtl");
  });

  it("goes by the first letter, skipping digits, marks and emoji, like dir=auto", () => {
    expect(textDirection("The wrench is in the workshop")).toBe("ltr");
    expect(textDirection("12 · 🔧 GP المفتاح")).toBe("ltr");
    expect(textDirection("## 3) שלום")).toBe("rtl");
  });

  it("is left to right when there is no letter at all", () => {
    expect(textDirection("")).toBe("ltr");
    expect(textDirection("123 ...")).toBe("ltr");
  });
});
