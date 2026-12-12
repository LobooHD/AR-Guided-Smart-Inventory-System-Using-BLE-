// The bench's settings: where the model server is and how every request is sampled. Kept in
// bench.config.json next to package.json (not in git); bench.config.example.json is the template.

import { readFileSync } from "node:fs";

export type BenchConfig = {
  /** llama-server's address. It must stay on this machine: the bench refuses anything else. */
  baseUrl: string;
  model: string;
  /** Name of the environment variable holding the server's key, never the key itself. */
  apiKeyEnv?: string;
  temperature: number;
  seed: number;
  maxTokens: number;
  timeoutMs: number;
  /** Added to every request body as is. This is where thinking is turned off for the model in use. */
  extraBody?: Record<string, unknown>;
};

const Defaults: BenchConfig = {
  baseUrl: "http://127.0.0.1:8080",
  model: "local",
  temperature: 0,
  seed: 7,
  maxTokens: 400,
  timeoutMs: 60_000,
};

/** The problems with a config, in words. Empty means it can be used. */
export function configProblems(c: BenchConfig): string[] {
  const problems: string[] = [];
  let host = "";
  try {
    host = new URL(c.baseUrl).hostname;
  } catch {
    problems.push(`baseUrl "${c.baseUrl}" is not a URL`);
  }
  if (host && !["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    problems.push(`baseUrl must point at this machine (127.0.0.1), not "${host}": photos never leave the PC`);
  }
  if (!(c.temperature >= 0 && c.temperature <= 2)) problems.push("temperature must be between 0 and 2");
  if (!Number.isInteger(c.maxTokens) || c.maxTokens < 1) problems.push("maxTokens must be a whole number above 0");
  if (!(c.timeoutMs >= 1000)) problems.push("timeoutMs must be at least 1000");
  return problems;
}

export function parseConfig(data: unknown): BenchConfig {
  if (typeof data !== "object" || data === null) throw new Error("the config must be a JSON object");
  const config = { ...Defaults, ...(data as Partial<BenchConfig>) };
  const problems = configProblems(config);
  if (problems.length > 0) throw new Error(`bench.config.json: ${problems.join("; ")}`);
  return config;
}

export function loadConfig(path: string): BenchConfig {
  return parseConfig(JSON.parse(readFileSync(path, "utf8")));
}
