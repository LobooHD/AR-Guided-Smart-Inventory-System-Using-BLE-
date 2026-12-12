// One JSON object per line, every line stamped with the run it belongs to, so a result can be
// traced back to the exact requests and answers behind it.

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Logger = {
  runId: string;
  event(kind: string, fields?: Record<string, unknown>): void;
};

/** Field names whose values are never written, whatever they hold. */
const Secret = /key|token|secret|password|authorization/i;

export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (Secret.test(name)) out[name] = "[redacted]";
    else if (typeof value === "string" && value.startsWith("data:image/")) out[name] = `[image ${value.length} chars]`;
    else out[name] = value;
  }
  return out;
}

export function lineFor(runId: string, kind: string, fields: Record<string, unknown>, now: Date): string {
  return JSON.stringify({ at: now.toISOString(), run: runId, kind, ...redact(fields) });
}

export function fileLogger(path: string, runId: string): Logger {
  mkdirSync(dirname(path), { recursive: true });
  return {
    runId,
    event(kind, fields = {}) {
      appendFileSync(path, lineFor(runId, kind, fields, new Date()) + "\n");
    },
  };
}

/** Keeps its lines in memory, for tests. */
export function memoryLogger(runId = "test"): Logger & { lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  return {
    runId,
    lines,
    event(kind, fields = {}) {
      lines.push(JSON.parse(lineFor(runId, kind, fields, new Date(0))));
    },
  };
}
