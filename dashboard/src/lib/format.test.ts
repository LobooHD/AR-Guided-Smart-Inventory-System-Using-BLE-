import { describe, expect, it } from "vitest";
import { NO_NAME, actionLabel, formatWhen, inSentence, personInSentence, plural, possessive, roleLabel, whenInSentence } from "./format";

describe("labels", () => {
  it("uses plain words people say on site", () => {
    expect(actionLabel("issue")).toBe("Borrowed");
    expect(actionLabel("return")).toBe("Returned");
    expect(actionLabel("condition")).toBe("Condition changed");
    expect(roleLabel("technician")).toBe("Technician");
    expect(roleLabel("employee")).toBe("Worker");
  });

  it("writes a missing name in lower case inside a sentence", () => {
    expect(inSentence("Someone")).toBe("someone");
    expect(inSentence("Salem Ali")).toBe("Salem Ali");
  });

  it("says 'this person' where a name was never filled in", () => {
    expect(personInSentence("Salem Ali")).toBe("Salem Ali");
    expect(personInSentence(NO_NAME)).toBe("this person");
    expect(possessive("Salem Ali")).toBe("Salem Ali's");
    expect(possessive("Salem Ali", true)).toBe("Salem Ali's");
    expect(possessive(NO_NAME)).toBe("this person's");
    expect(possessive(NO_NAME, true)).toBe("This person's");
  });

  it("has a word for history entries it doesn't recognise", () => {
    expect(actionLabel(null)).toBe("Updated");
  });
});

describe("formatWhen", () => {
  const now = new Date(2026, 9, 2, 12, 0);

  it("says 'A moment ago' for a server time that has not arrived yet", () => {
    expect(formatWhen(null, now)).toBe("A moment ago");
  });

  it("says today and yesterday in words, with a 12-hour clock", () => {
    expect(formatWhen(new Date(2026, 9, 2, 17, 30), now)).toBe("Today at 5:30 pm");
    expect(formatWhen(new Date(2026, 9, 2, 0, 5), now)).toBe("Today at 12:05 am");
    expect(formatWhen(new Date(2026, 9, 1, 23, 59), now)).toBe("Yesterday at 11:59 pm");
    expect(formatWhen(new Date(2026, 9, 2, 12, 0), now)).toBe("Today at 12:00 pm");
  });

  it("leaves the year out for this year", () => {
    expect(formatWhen(new Date(2026, 2, 5, 9, 30), now)).toBe("5 Mar at 9:30 am");
  });

  it("shows the year for older entries, so they can't pass for recent ones", () => {
    expect(formatWhen(new Date(2025, 2, 5, 9, 30), now)).toBe("5 Mar 2025 at 9:30 am");
  });

  it("reads naturally in the middle of a sentence", () => {
    expect(whenInSentence(new Date(2026, 9, 2, 9, 0), now)).toBe("today at 9:00 am");
    expect(whenInSentence(new Date(2026, 2, 5, 9, 30), now)).toBe("5 Mar at 9:30 am");
    expect(whenInSentence(null, now)).toBe("a moment ago");
  });
});

describe("plural", () => {
  it("counts one and many", () => {
    expect(plural(1, "tool")).toBe("1 tool");
    expect(plural(0, "tool")).toBe("0 tools");
    expect(plural(2, "person", "people")).toBe("2 people");
  });
});
