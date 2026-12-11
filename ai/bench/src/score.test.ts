import { describe, expect, it } from "vitest";
import { countDamage, missRateUpperBound, parseArgs, percentile, readCondition, readSecondLook, scenarioLines, scenarioOf, scoreToolCase } from "./score.ts";

const call = (name: string, args: unknown) => ({ name, arguments: typeof args === "string" ? args : JSON.stringify(args) });
const where = { call: "where_is", args: { equipmentId: "eq-pipe-wrench" } };

describe("scoreToolCase", () => {
  it("passes the one expected call with the expected arguments", () => {
    expect(scoreToolCase(where, [call("where_is", { equipmentId: "eq-pipe-wrench" })]).pass).toBe(true);
  });
  it("fails when nothing is called", () => {
    expect(scoreToolCase(where, [])).toEqual({ pass: false, why: "no call, expected where_is" });
  });
  it("fails on a second call, even a right one", () => {
    const right = call("where_is", { equipmentId: "eq-pipe-wrench" });
    expect(scoreToolCase(where, [right, right]).pass).toBe(false);
  });
  it("fails on the wrong function", () => {
    expect(scoreToolCase(where, [call("get_tool", { equipmentId: "eq-pipe-wrench" })]).why).toContain("called get_tool");
  });
  it("fails on the wrong tool", () => {
    expect(scoreToolCase(where, [call("where_is", { equipmentId: "eq-torque-wrench" })]).pass).toBe(false);
  });
  it("fails on a missing argument", () => {
    expect(scoreToolCase(where, [call("where_is", {})]).pass).toBe(false);
  });
  it("fails on an argument nobody asked for", () => {
    expect(scoreToolCase(where, [call("where_is", { equipmentId: "eq-pipe-wrench", exact: true })]).why).toBe("unexpected argument exact");
  });
  it("fails on arguments that are not an object", () => {
    expect(scoreToolCase(where, [call("where_is", "[1]")]).why).toBe("the arguments are not a JSON object");
    expect(scoreToolCase(where, [call("where_is", "{oops")]).pass).toBe(false);
  });
  it("compares numbers as numbers", () => {
    const look = { call: "look_at_slot", args: { slot: 3 } };
    expect(scoreToolCase(look, [call("look_at_slot", { slot: 3 })]).pass).toBe(true);
    expect(scoreToolCase(look, [call("look_at_slot", { slot: "3" })]).pass).toBe(false);
  });
  it("needs free-text arguments to be there and not blank", () => {
    const order = { call: "draft_part_order", args: { equipmentId: "eq-pipe-wrench" }, freeArgs: ["part"] };
    expect(scoreToolCase(order, [call("draft_part_order", { equipmentId: "eq-pipe-wrench", part: "jaw" })]).pass).toBe(true);
    expect(scoreToolCase(order, [call("draft_part_order", { equipmentId: "eq-pipe-wrench", part: "  " })]).pass).toBe(false);
    expect(scoreToolCase(order, [call("draft_part_order", { equipmentId: "eq-pipe-wrench" })]).pass).toBe(false);
    expect(scoreToolCase(order, [call("draft_part_order", { equipmentId: "eq-pipe-wrench", part: 7 })]).pass).toBe(false);
  });
  it("accepts no arguments at all for a function that takes none", () => {
    expect(scoreToolCase({ call: "list_overdue", args: {} }, [call("list_overdue", "")]).pass).toBe(true);
  });
  it("passes a no-call case only when nothing is called", () => {
    expect(scoreToolCase({ call: null }, []).pass).toBe(true);
    expect(scoreToolCase({ call: null }, [call("get_tool", {})])).toEqual({ pass: false, why: "called get_tool when no call was right" });
  });
});

describe("parseArgs", () => {
  it("reads an object, treats blank as none, refuses the rest", () => {
    expect(parseArgs('{"a":1}')).toEqual({ a: 1 });
    expect(parseArgs("  ")).toEqual({});
    expect(parseArgs("null")).toBeNull();
    expect(parseArgs("[]")).toBeNull();
    expect(parseArgs("7")).toBeNull();
  });
});

describe("readSecondLook", () => {
  it("reads one of the four choices", () => {
    expect(readSecondLook('{"choice":"zoom_in"}')).toBe("zoom_in");
    expect(readSecondLook('{"choice":"retake"}')).toBe("retake");
  });
  it("refuses anything else", () => {
    for (const text of ['{"choice":"spin"}', '{"choice":"zoom_in","pan":40}', '{"choice":2}', "zoom_in", "null", "{}", '"zoom_in"']) {
      expect(readSecondLook(text)).toBeNull();
    }
  });
});

describe("readCondition", () => {
  it("reads the fixed shape", () => {
    expect(readCondition('{"verdict":"damaged","findings":["bent jaw"]}')).toEqual({ verdict: "damaged", findings: ["bent jaw"] });
    expect(readCondition('{"verdict":"good","findings":[]}')?.verdict).toBe("good");
    expect(readCondition('{"verdict":"unsure","findings":[]}')?.verdict).toBe("unsure");
  });
  it("refuses another verdict, missing or wrong findings, and non-JSON", () => {
    for (const text of ['{"verdict":"fine","findings":[]}', '{"verdict":"good"}', '{"verdict":"good","findings":[1]}', '{"verdict":"good","findings":"none"}', "good", "null"]) {
      expect(readCondition(text)).toBeNull();
    }
  });
});

describe("countDamage", () => {
  it("puts every photo in exactly one box", () => {
    const c = countDamage([
      { truth: "damaged", answer: "good" },
      { truth: "damaged", answer: "damaged" },
      { truth: "damaged", answer: "unsure" },
      { truth: "good", answer: "good" },
      { truth: "good", answer: "damaged" },
      { truth: "good", answer: "unsure" },
    ]);
    expect(c).toEqual({ missed: 1, damagedFlagged: 1, damagedUnsure: 1, goodCleared: 1, falseFlags: 1, goodUnsure: 1, unreadable: 0 });
  });
  it("counts an unreadable answer as unsure, never as good or damaged", () => {
    const c = countDamage([
      { truth: "damaged", answer: null },
      { truth: "good", answer: null },
    ]);
    expect(c).toEqual({ missed: 0, damagedFlagged: 0, damagedUnsure: 1, goodCleared: 0, falseFlags: 0, goodUnsure: 1, unreadable: 2 });
  });
});

describe("missRateUpperBound", () => {
  it("is about 3/n when nothing was missed", () => {
    expect(missRateUpperBound(0, 10)).toBeCloseTo(0.2589, 3);
    expect(missRateUpperBound(0, 30)).toBeCloseTo(0.095, 3);
    expect(missRateUpperBound(0, 100)).toBeCloseTo(0.0295, 3);
  });
  it("grows with each miss", () => {
    expect(missRateUpperBound(1, 30)).toBeCloseTo(0.1486, 3);
    expect(missRateUpperBound(2, 30)).toBeGreaterThan(missRateUpperBound(1, 30));
  });
  it("is certain of nothing with no photos or all missed", () => {
    expect(missRateUpperBound(0, 0)).toBe(1);
    expect(missRateUpperBound(5, 5)).toBe(1);
    expect(missRateUpperBound(6, 5)).toBe(1);
  });
});

describe("percentile", () => {
  it("uses the nearest rank", () => {
    const values = [50, 10, 40, 20, 30];
    expect(percentile(values, 0.5)).toBe(30);
    expect(percentile(values, 0.95)).toBe(50);
    expect(percentile(values, 0.2)).toBe(10);
    expect(percentile(values, 0.21)).toBe(20);
    expect(percentile(values, 0)).toBe(10);
    expect(percentile(values, 1)).toBe(50);
    expect(values).toEqual([50, 10, 40, 20, 30]);
  });
  it("has no answer for no samples", () => {
    expect(percentile([], 0.5)).toBeNaN();
  });
});

describe("scenarios", () => {
  it("takes the scenario from the file name, on either kind of path", () => {
    expect(scenarioOf("C:\\photos\\damaged\\s4-tape-001.jpg")).toBe("s4");
    expect(scenarioOf("/photos/good/s1-a.png")).toBe("s1");
    expect(scenarioOf("/photos/good/plain.png")).toBe("all");
    expect(scenarioOf("/photos/good/-odd.png")).toBe("all");
    expect(scenarioOf("")).toBe("all");
  });
  it("counts each scenario, sorted by name, with unreadable answers as unsure", () => {
    expect(
      scenarioLines([
        { scenario: "s2", truth: "damaged", answer: "good" },
        { scenario: "s1", truth: "good", answer: "good" },
        { scenario: "s2", truth: "damaged", answer: null },
        { scenario: "s2", truth: "damaged", answer: "damaged" },
      ]),
    ).toEqual(["Scenario s1 (truly good, 1 photos): called good 1, damaged 0, unsure 0", "Scenario s2 (truly damaged, 3 photos): called good 1, damaged 1, unsure 1"]);
    expect(scenarioLines([])).toEqual([]);
  });
});
