// Talks to llama-server's OpenAI-style chat endpoint. Same client as ai/bench/src/llm.ts (kept as a
// copy so the two packages install on their own); change both together.

import type { LlmConfig } from "./config.ts";

/** One function the model asked for. id ties the result message to it (llama-server sends one). */
export type ToolCall = { id?: string; name: string; arguments: string };

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type Message =
  | { role: "system" | "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  /** The result of one function the model asked for, sent back so it can answer from it. */
  | { role: "tool"; tool_call_id: string; content: string };

export type ChatRequest = {
  messages: Message[];
  tools?: unknown[];
  /** A JSON schema the answer must match. */
  schema?: { name: string; schema: unknown };
  maxTokens?: number;
};

export type ChatAnswer = {
  text: string;
  toolCalls: ToolCall[];
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
  ms: number;
};

export type StreamAnswer = { text: string; firstTokenMs: number | null; ms: number; completionTokens: number };

export class LlmError extends Error {}

export function bodyFor(config: LlmConfig, request: ChatRequest, stream: boolean): Record<string, unknown> {
  return {
    model: config.model,
    messages: request.messages,
    temperature: config.temperature,
    seed: config.seed,
    max_tokens: request.maxTokens ?? config.maxTokens,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(request.tools ? { tools: request.tools, tool_choice: "auto" } : {}),
    ...(request.schema
      ? { response_format: { type: "json_schema", json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema } } }
      : {}),
    ...(config.extraBody ?? {}),
  };
}

function headers(config: LlmConfig): Record<string, string> {
  const key = config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined;
  return { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) };
}

async function post(config: LlmConfig, body: Record<string, unknown>): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(new URL("/v1/chat/completions", config.baseUrl), {
      method: "POST",
      headers: headers(config),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    throw new LlmError(name === "TimeoutError" ? `no answer within ${config.timeoutMs} ms` : `the model server did not answer: ${String(error)}`);
  }
  if (!response.ok) throw new LlmError(`the model server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
}

/** The parts of a whole (not streamed) answer the bench uses. */
export function readAnswer(data: unknown, ms: number): ChatAnswer {
  const d = data as { choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const choice = d?.choices?.[0];
  if (!choice?.message) throw new LlmError("the answer has no message");
  return {
    text: choice.message.content ?? "",
    toolCalls: (choice.message.tool_calls ?? []).map((c) => ({ ...(c.id ? { id: c.id } : {}), name: c.function?.name ?? "", arguments: c.function?.arguments ?? "" })),
    finishReason: choice.finish_reason ?? "",
    promptTokens: d.usage?.prompt_tokens ?? 0,
    completionTokens: d.usage?.completion_tokens ?? 0,
    ms,
  };
}

export async function chat(config: LlmConfig, request: ChatRequest): Promise<ChatAnswer> {
  const started = performance.now();
  const response = await post(config, bodyFor(config, request, false));
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new LlmError("the answer was not JSON");
  }
  return readAnswer(data, performance.now() - started);
}

/** The text pieces and the token count in one block of a streamed answer ("data: {...}" lines). */
export function readStreamBlock(block: string): { pieces: string[]; completionTokens: number | null; done: boolean } {
  const pieces: string[] = [];
  let completionTokens: number | null = null;
  let done = false;
  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") {
      done = true;
      continue;
    }
    let event: { choices?: { delta?: { content?: string | null } }[]; usage?: { completion_tokens?: number } | null };
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    const piece = event.choices?.[0]?.delta?.content;
    if (typeof piece === "string" && piece.length > 0) pieces.push(piece);
    if (typeof event.usage?.completion_tokens === "number") completionTokens = event.usage.completion_tokens;
  }
  return { pieces, completionTokens, done };
}

export async function chatStream(config: LlmConfig, request: ChatRequest): Promise<StreamAnswer> {
  const started = performance.now();
  const response = await post(config, bodyFor(config, request, true));
  if (!response.body) throw new LlmError("the streamed answer has no body");
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let firstTokenMs: number | null = null;
  let completionTokens = 0;
  const take = (block: string) => {
    const read = readStreamBlock(block);
    if (read.pieces.length > 0 && firstTokenMs === null) firstTokenMs = performance.now() - started;
    text += read.pieces.join("");
    if (read.completionTokens !== null) completionTokens = read.completionTokens;
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      take(buffer.slice(0, cut));
      buffer = buffer.slice(cut + 2);
    }
  }
  take(buffer);
  return { text, firstTokenMs, ms: performance.now() - started, completionTokens };
}

/** Whether the model server is up and has its model loaded (llama-server's /health). */
export async function modelUp(config: LlmConfig): Promise<boolean> {
  try {
    const response = await fetch(new URL("/health", config.baseUrl), { headers: headers(config), signal: AbortSignal.timeout(3000) });
    return response.ok;
  } catch {
    return false;
  }
}
