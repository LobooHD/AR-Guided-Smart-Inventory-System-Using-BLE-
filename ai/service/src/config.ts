// The service's settings, all from environment variables so nothing secret sits in a file in
// git. The model server must be on this machine; the service refuses any other address.

import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type LlmConfig = {
  baseUrl: string;
  model: string;
  /** Name of the environment variable holding the model server's key, never the key itself. */
  apiKeyEnv?: string;
  temperature: number;
  seed: number;
  maxTokens: number;
  timeoutMs: number;
  extraBody?: Record<string, unknown>;
};

export type ServiceConfig = {
  llm: LlmConfig;
  firebase: { apiKey: string; projectId: string; authDomain: string };
  /** Set to use the local emulators instead of the real project. */
  emulator?: { host: string; firestorePort: number; authPort: number };
  account: { email: string; password: string };
  logPath: string;
  heartbeatMs: number;
  /** A folder of <tool id>.jpg photos used as the reference when a tool has none in the database. */
  referencesDir: string;
  /** "agent": the conversational assistant with memory (ADR 0011). "strict": the model only picks a tool (ADR 0010). */
  chatMode: "agent" | "strict";
  /** For the dates the assistant says; this PC's zone unless GP_AI_TIME_ZONE is set. */
  timeZone: string;
  /** Phone alerts: the path of the Firebase service-account key file (GP_FCM_KEY_FILE), kept outside the repo. None: no alerts. */
  push?: { keyFile: string };
};

export const AiUid = "ai-assistant";

/** The repo's root folder; a key file inside it could end up in git, so it is refused. */
const RepoRoot = resolve(fileURLToPath(new URL("../../../", import.meta.url)));

/** Problems with the push key's path (not its content, which is read at start). */
export function pushKeyProblems(keyFile: string, repoRoot = RepoRoot): string[] {
  const full = resolve(keyFile);
  const inside = relative(repoRoot, full);
  const problems: string[] = [];
  if (!full.toLowerCase().endsWith(".json")) problems.push("GP_FCM_KEY_FILE must be the .json key file");
  if (inside === "" || (!inside.startsWith("..") && !isAbsolute(inside))) problems.push("GP_FCM_KEY_FILE must be outside the project folder, so the key never ends up in git");
  return problems;
}
export const Version = "0.2.0";

type Env = Record<string, string | undefined>;

export function llmProblems(c: LlmConfig): string[] {
  const problems: string[] = [];
  let host = "";
  try {
    host = new URL(c.baseUrl).hostname;
  } catch {
    problems.push(`GP_AI_LLM_URL "${c.baseUrl}" is not a URL`);
  }
  if (host && !["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    problems.push(`the model server must be on this machine (127.0.0.1), not "${host}"`);
  }
  if (!(c.timeoutMs >= 1000)) problems.push("GP_AI_LLM_TIMEOUT_MS must be at least 1000");
  return problems;
}

/** Reads the settings. Throws one error naming everything that is missing or wrong. */
export function configFrom(env: Env): ServiceConfig {
  const problems: string[] = [];
  const need = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) problems.push(`${name} is not set`);
    return value ?? "";
  };
  const llm: LlmConfig = {
    baseUrl: env.GP_AI_LLM_URL?.trim() || "http://127.0.0.1:8080",
    model: env.GP_AI_LLM_MODEL?.trim() || "qwen3.8-27b",
    apiKeyEnv: "LLAMA_API_KEY",
    temperature: 0,
    seed: 7,
    maxTokens: 300,
    timeoutMs: Number(env.GP_AI_LLM_TIMEOUT_MS ?? 30_000),
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
  };
  problems.push(...llmProblems(llm));
  const projectId = need("GP_FIREBASE_PROJECT_ID");
  const config: ServiceConfig = {
    llm,
    firebase: {
      apiKey: need("GP_FIREBASE_API_KEY"),
      projectId,
      authDomain: env.GP_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
    },
    emulator: env.GP_FIREBASE_EMULATOR_HOST?.trim()
      ? {
          host: env.GP_FIREBASE_EMULATOR_HOST.trim(),
          firestorePort: Number(env.GP_FIRESTORE_EMULATOR_PORT ?? 8080),
          authPort: Number(env.GP_AUTH_EMULATOR_PORT ?? 9099),
        }
      : undefined,
    account: { email: need("GP_AI_EMAIL"), password: need("GP_AI_PASSWORD") },
    logPath: env.GP_AI_LOG?.trim() || "logs/ai-service.jsonl",
    heartbeatMs: Number(env.GP_AI_HEARTBEAT_MS ?? 30_000),
    referencesDir: env.GP_AI_REFERENCES_DIR?.trim() || "references",
    chatMode: env.GP_AI_CHAT_MODE?.trim() === "strict" ? "strict" : "agent",
    timeZone: env.GP_AI_TIME_ZONE?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(env.GP_FCM_KEY_FILE?.trim() ? { push: { keyFile: env.GP_FCM_KEY_FILE.trim() } } : {}),
  };
  if (config.push) problems.push(...pushKeyProblems(config.push.keyFile));
  if (env.GP_AI_CHAT_MODE?.trim() && !["agent", "strict"].includes(env.GP_AI_CHAT_MODE.trim())) problems.push('GP_AI_CHAT_MODE must be "agent" or "strict"');
  try {
    new Intl.DateTimeFormat("en", { timeZone: config.timeZone });
  } catch {
    problems.push(`GP_AI_TIME_ZONE "${config.timeZone}" is not a time zone`);
  }
  if (config.emulator && !(Number.isInteger(config.emulator.firestorePort) && Number.isInteger(config.emulator.authPort))) {
    problems.push("the emulator ports must be whole numbers");
  }
  if (!(config.heartbeatMs >= 5000)) problems.push("GP_AI_HEARTBEAT_MS must be at least 5000");
  if (problems.length > 0) throw new Error(`AI service settings: ${problems.join("; ")}`);
  return config;
}
