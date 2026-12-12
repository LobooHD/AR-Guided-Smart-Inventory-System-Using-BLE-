// Turns the bench results into the page a person reads: what passed, what did not, and the
// overall go or no-go.

import type { BenchResult } from "./benches.ts";

export function goNoGo(results: BenchResult[]): "GO" | "NO-GO" {
  return results.length > 0 && results.every((r) => r.gates.every((g) => g.pass)) ? "GO" : "NO-GO";
}

export function reportText(results: BenchResult[], header: string[]): string {
  const lines = ["# Bench result", "", ...header, "", `**Overall: ${goNoGo(results)}** (every check below must pass)`, ""];
  for (const result of results) {
    lines.push(`## ${result.name}`, "", "| Check | Result | Bar | Pass |", "| --- | --- | --- | --- |");
    for (const g of result.gates) lines.push(`| ${g.name} | ${g.value.replaceAll("|", "/")} | ${g.bar} | ${g.pass ? "yes" : "NO"} |`);
    lines.push("");
    for (const note of result.notes) lines.push(`- ${note}`);
    lines.push("");
  }
  return lines.join("\n");
}
