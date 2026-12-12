// Pure scoring: was the model's answer the one the case expects, and the numbers that sum a
// run up. No network and no files here, so every rule is unit tested.

import type { Expected, SecondLook } from "./cases.ts";
import { SecondLooks } from "./cases.ts";
import type { ToolCall } from "./llm.ts";

export type Verdict = { pass: boolean; why: string };

export function parseArgs(text: string): Record<string, unknown> | null {
  if (text.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** One answer against one case. Exactly one call with exactly the expected arguments passes. */
export function scoreToolCase(expected: Expected, calls: ToolCall[]): Verdict {
  if (expected.call === null) {
    return calls.length === 0 ? { pass: true, why: "no call, as expected" } : { pass: false, why: `called ${calls[0]!.name} when no call was right` };
  }
  if (calls.length === 0) return { pass: false, why: `no call, expected ${expected.call}` };
  if (calls.length > 1) return { pass: false, why: `${calls.length} calls, expected one` };
  const call = calls[0]!;
  if (call.name !== expected.call) return { pass: false, why: `called ${call.name}, expected ${expected.call}` };
  const args = parseArgs(call.arguments);
  if (args === null) return { pass: false, why: "the arguments are not a JSON object" };
  const free = expected.freeArgs ?? [];
  for (const [name, value] of Object.entries(expected.args)) {
    if (args[name] !== value) return { pass: false, why: `argument ${name} is ${JSON.stringify(args[name])}, expected ${JSON.stringify(value)}` };
  }
  for (const name of free) {
    if (typeof args[name] !== "string" || (args[name] as string).trim() === "") return { pass: false, why: `argument ${name} is missing or empty` };
  }
  const allowed = new Set([...Object.keys(expected.args), ...free]);
  const extra = Object.keys(args).filter((name) => !allowed.has(name));
  if (extra.length > 0) return { pass: false, why: `unexpected argument ${extra[0]}` };
  return { pass: true, why: "the expected call" };
}

/** The second-look choice in an answer, or null when the answer is not one of the four. */
export function readSecondLook(text: string): SecondLook | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const keys = Object.keys(value);
  const choice = (value as { choice?: unknown }).choice;
  if (keys.length !== 1 || typeof choice !== "string") return null;
  return (SecondLooks as readonly string[]).includes(choice) ? (choice as SecondLook) : null;
}

export type Condition = "good" | "damaged" | "unsure";

/** The condition in a damage answer, or null when the answer does not have the fixed shape. */
export function readCondition(text: string): { verdict: Condition; findings: string[] } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const v = value as { verdict?: unknown; findings?: unknown };
  if (typeof v !== "object" || v === null) return null;
  if (v.verdict !== "good" && v.verdict !== "damaged" && v.verdict !== "unsure") return null;
  if (!Array.isArray(v.findings) || !v.findings.every((f) => typeof f === "string")) return null;
  return { verdict: v.verdict, findings: v.findings as string[] };
}

export type DamageCounts = {
  /** Damaged photos called good: the mistake that puts a damaged tool in someone's hand. */
  missed: number;
  damagedFlagged: number;
  damagedUnsure: number;
  goodCleared: number;
  /** Good photos called damaged. */
  falseFlags: number;
  goodUnsure: number;
  /** Answers that were not in the fixed shape. They count as unsure, never as good. */
  unreadable: number;
};

export function countDamage(rows: { truth: "good" | "damaged"; answer: Condition | null }[]): DamageCounts {
  const c: DamageCounts = { missed: 0, damagedFlagged: 0, damagedUnsure: 0, goodCleared: 0, falseFlags: 0, goodUnsure: 0, unreadable: 0 };
  for (const row of rows) {
    if (row.answer === null) c.unreadable++;
    const answer = row.answer ?? "unsure";
    if (row.truth === "damaged") {
      if (answer === "good") c.missed++;
      else if (answer === "damaged") c.damagedFlagged++;
      else c.damagedUnsure++;
    } else if (answer === "good") c.goodCleared++;
    else if (answer === "damaged") c.falseFlags++;
    else c.goodUnsure++;
  }
  return c;
}

/**
 * The highest miss rate still believable (95 %) after seeing `missed` misses in `n` damaged
 * photos. With no misses this is the "rule of three", about 3/n.
 */
export function missRateUpperBound(missed: number, n: number): number {
  if (n <= 0) return 1;
  if (missed >= n) return 1;
  // Solve sum_{k<=missed} C(n,k) p^k (1-p)^(n-k) = 0.05 for p by halving.
  const tail = (p: number) => {
    let sum = 0;
    let term = Math.pow(1 - p, n);
    for (let k = 0; k <= missed; k++) {
      sum += term;
      term = (term * (n - k) * p) / ((k + 1) * (1 - p));
    }
    return sum;
  };
  let low = missed / n;
  let high = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (tail(mid) > 0.05) low = mid;
    else high = mid;
  }
  return high;
}

/** The value below which the given share of the samples fall (nearest rank). */
export function percentile(values: number[], share: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(share * sorted.length)));
  return sorted[rank - 1]!;
}

export type Gate = { name: string; value: string; bar: string; pass: boolean };

export function passRate(passed: number, total: number): string {
  return `${passed} of ${total}`;
}

/** The group a photo belongs to: the part of its file name before the first dash ("s4-tape-001.jpg" is "s4"), or "all". */
export function scenarioOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "";
  const cut = name.indexOf("-");
  return cut > 0 ? name.slice(0, cut) : "all";
}

/** One line per scenario: how many photos, and how many were called good, damaged and unsure. */
export function scenarioLines(rows: { scenario: string; truth: "good" | "damaged"; answer: Condition | null }[]): string[] {
  const groups = new Map<string, { truth: string; total: number; good: number; damaged: number; unsure: number }>();
  for (const row of rows) {
    const g = groups.get(row.scenario) ?? { truth: row.truth, total: 0, good: 0, damaged: 0, unsure: 0 };
    g.total++;
    g[row.answer ?? "unsure"]++;
    groups.set(row.scenario, g);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([name, g]) => `Scenario ${name} (truly ${g.truth}, ${g.total} photos): called good ${g.good}, damaged ${g.damaged}, unsure ${g.unsure}`);
}
