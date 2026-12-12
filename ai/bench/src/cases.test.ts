import { describe, expect, it } from "vitest";
import { lookCases, toolCases } from "./cases.ts";
import { Tools } from "./inventory.ts";
import { scoreToolCase } from "./score.ts";
import { ToolDefs, ToolNames } from "./tools.ts";

describe("toolCases", () => {
  const cases = toolCases();
  it("is exactly 100 cases with unique ids and questions", () => {
    expect(cases).toHaveLength(100);
    expect(new Set(cases.map((c) => c.id)).size).toBe(100);
    expect(new Set(cases.map((c) => c.question)).size).toBe(100);
  });
  it("is the same list every time", () => {
    expect(toolCases()).toEqual(cases);
  });
  it("leaves no template marker in a question", () => {
    for (const c of cases) expect(c.question).not.toMatch(/[{}]/);
  });
  it("expects only functions that exist, with arguments their definitions allow", () => {
    for (const c of cases) {
      if (c.expected.call === null) continue;
      const def = ToolDefs.find((t) => t.function.name === c.expected.call);
      expect(def, c.id).toBeDefined();
      const props = def!.function.parameters.properties as Record<string, { enum?: unknown[] }>;
      const named = [...Object.keys(c.expected.args), ...(c.expected.freeArgs ?? [])];
      expect(named.sort(), c.id).toEqual([...def!.function.parameters.required].sort());
      for (const [name, value] of Object.entries(c.expected.args)) expect(props[name]!.enum, c.id).toContain(value);
    }
  });
  it("covers every function and every tool, and has cases where no call is right", () => {
    const called = new Set(cases.map((c) => c.expected.call));
    for (const name of ToolNames) expect(called.has(name), name).toBe(true);
    expect(cases.filter((c) => c.expected.call === null)).toHaveLength(15);
    for (const tool of Tools) {
      expect(cases.filter((c) => c.expected.call !== null && c.expected.args.equipmentId === tool.id).length, tool.id).toBe(14);
    }
  });
  it("is passed by a perfect answer to every case", () => {
    for (const c of cases) {
      const e = c.expected;
      const calls = e.call === null ? [] : [{ name: e.call, arguments: JSON.stringify({ ...e.args, ...Object.fromEntries((e.freeArgs ?? []).map((f) => [f, "x"])) }) }];
      expect(scoreToolCase(e, calls).pass, c.id).toBe(true);
    }
  });
});

describe("lookCases", () => {
  it("is exactly 100 unique cases", () => {
    const cases = lookCases();
    expect(cases).toHaveLength(100);
    expect(new Set(cases.map((c) => c.firstLook)).size).toBe(100);
    expect(new Set(cases.map((c) => c.id)).size).toBe(100);
  });
});

describe("ToolDefs", () => {
  it("closes every argument list and names only inventory tools", () => {
    for (const def of ToolDefs) {
      expect(def.function.parameters.additionalProperties).toBe(false);
      const id = (def.function.parameters.properties as { equipmentId?: { enum: string[] } }).equipmentId;
      if (id) expect(id.enum).toEqual(Tools.map((t) => t.id));
    }
    expect(new Set(ToolNames).size).toBe(ToolNames.length);
  });
});
