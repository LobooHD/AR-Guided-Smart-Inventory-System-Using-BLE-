import { afterEach, describe, expect, it } from "vitest";
import { parseConfig, configProblems, type BenchConfig } from "./config.ts";
import { callReply, startFake, textReply, type Fake } from "./fake-server.ts";
import { bodyFor, chat, chatStream, LlmError, readAnswer, readStreamBlock } from "./llm.ts";

let fake: Fake | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  delete process.env.BENCH_TEST_KEY;
});

const config = (url: string, more: Partial<BenchConfig> = {}): BenchConfig => parseConfig({ baseUrl: url, model: "m", timeoutMs: 1000, ...more });
const hello = { messages: [{ role: "user" as const, content: "hi" }] };

describe("config", () => {
  it("fills in defaults", () => {
    expect(parseConfig({})).toMatchObject({ baseUrl: "http://127.0.0.1:8080", temperature: 0, seed: 7, maxTokens: 400 });
  });
  it("refuses a server that is not this machine", () => {
    expect(() => parseConfig({ baseUrl: "http://192.168.1.20:8080" })).toThrow(/must point at this machine/);
    expect(() => parseConfig({ baseUrl: "https://api.example.com" })).toThrow(/must point at this machine/);
    expect(configProblems(parseConfig({ baseUrl: "http://localhost:9000" }))).toEqual([]);
  });
  it("names each bad value", () => {
    const bad = { baseUrl: "nope", model: "m", temperature: 3, seed: 1, maxTokens: 0, timeoutMs: 10 };
    expect(configProblems(bad)).toEqual(['baseUrl "nope" is not a URL', "temperature must be between 0 and 2", "maxTokens must be a whole number above 0", "timeoutMs must be at least 1000"]);
    expect(() => parseConfig(null)).toThrow(/JSON object/);
  });
});

describe("bodyFor", () => {
  it("sends the sampling settings, and tools and a schema only when asked", () => {
    const c = parseConfig({ model: "q", temperature: 0, seed: 3, maxTokens: 50 });
    expect(bodyFor(c, hello, false)).toEqual({ model: "q", messages: hello.messages, temperature: 0, seed: 3, max_tokens: 50, stream: false });
    const full = bodyFor(c, { ...hello, tools: [{ a: 1 }], schema: { name: "s", schema: { type: "object" } }, maxTokens: 9 }, true);
    expect(full).toMatchObject({ max_tokens: 9, stream: true, stream_options: { include_usage: true }, tools: [{ a: 1 }], tool_choice: "auto" });
    expect(full.response_format).toEqual({ type: "json_schema", json_schema: { name: "s", strict: true, schema: { type: "object" } } });
  });
  it("adds the extra body last, so it can turn thinking off", () => {
    const c = parseConfig({ extraBody: { chat_template_kwargs: { enable_thinking: false } } });
    expect(bodyFor(c, hello, false).chat_template_kwargs).toEqual({ enable_thinking: false });
  });
});

describe("chat", () => {
  it("returns the text and the token counts", async () => {
    fake = await startFake(() => textReply("hello"));
    const answer = await chat(config(fake.url), hello);
    expect(answer).toMatchObject({ text: "hello", toolCalls: [], finishReason: "stop", promptTokens: 10, completionTokens: 5 });
    expect(answer.ms).toBeGreaterThan(0);
    expect(fake.requests[0]!.body.model).toBe("m");
    expect(fake.requests[0]!.authorization).toBeUndefined();
  });
  it("returns a tool call", async () => {
    fake = await startFake(() => callReply("where_is", { equipmentId: "eq-pipe-wrench" }));
    const answer = await chat(config(fake.url), hello);
    expect(answer.text).toBe("");
    expect(answer.toolCalls).toEqual([{ name: "where_is", arguments: '{"equipmentId":"eq-pipe-wrench"}' }]);
  });
  it("sends the key from the named environment variable, and only then", async () => {
    fake = await startFake(() => textReply("ok"));
    process.env.BENCH_TEST_KEY = "s3cret";
    await chat(config(fake.url, { apiKeyEnv: "BENCH_TEST_KEY" }), hello);
    await chat(config(fake.url, { apiKeyEnv: "BENCH_NOT_SET" }), hello);
    expect(fake.requests.map((r) => r.authorization)).toEqual(["Bearer s3cret", undefined]);
  });
  it("turns a server error, a non-JSON answer, an empty answer and silence into LlmError", async () => {
    fake = await startFake((body) => {
      const n = (body.messages as { content: string }[])[0]!.content;
      if (n === "500") return { kind: "raw", status: 500, text: "boom" };
      if (n === "text") return { kind: "raw", text: "not json" };
      if (n === "empty") return { kind: "json", body: { choices: [] } };
      return { kind: "hang" };
    });
    const ask = (content: string) => chat(config(fake!.url), { messages: [{ role: "user", content }] });
    await expect(ask("500")).rejects.toThrow(/answered 500: boom/);
    await expect(ask("text")).rejects.toThrow(/not JSON/);
    await expect(ask("empty")).rejects.toThrow(/no message/);
    await expect(ask("hang")).rejects.toThrow(/no answer within 1000 ms/);
    await expect(ask("hang")).rejects.toBeInstanceOf(LlmError);
  });
  it("says so when nothing is listening", async () => {
    await expect(chat(config("http://127.0.0.1:9"), hello)).rejects.toThrow(/did not answer/);
  });
});

describe("readAnswer", () => {
  it("copes with missing optional parts", () => {
    expect(readAnswer({ choices: [{ message: {} }] }, 5)).toEqual({ text: "", toolCalls: [], finishReason: "", promptTokens: 0, completionTokens: 0, ms: 5 });
    expect(readAnswer({ choices: [{ message: { tool_calls: [{}] } }] }, 1).toolCalls).toEqual([{ name: "", arguments: "" }]);
    expect(() => readAnswer(null, 1)).toThrow(LlmError);
  });
});

describe("streaming", () => {
  it("reads the pieces, the token count and the end marker from a block", () => {
    const block = ['data: {"choices":[{"delta":{"content":"He"}}]}', ": comment", "data: not json", 'data: {"choices":[{"delta":{"content":""}}]}', 'data: {"choices":[],"usage":{"completion_tokens":4}}', "data: [DONE]"].join("\n");
    expect(readStreamBlock(block)).toEqual({ pieces: ["He"], completionTokens: 4, done: true });
    expect(readStreamBlock("")).toEqual({ pieces: [], completionTokens: null, done: false });
  });
  it("joins a streamed answer and times its first word", async () => {
    fake = await startFake(() => ({ kind: "stream", pieces: ["A torque ", "wrench ", "tightens."], completionTokens: 7 }));
    const answer = await chatStream(config(fake.url), hello);
    expect(answer.text).toBe("A torque wrench tightens.");
    expect(answer.completionTokens).toBe(7);
    expect(answer.firstTokenMs).not.toBeNull();
    expect(answer.firstTokenMs!).toBeLessThanOrEqual(answer.ms);
    expect(fake.requests[0]!.body.stream).toBe(true);
  });
  it("reports no first word when the stream is empty", async () => {
    fake = await startFake(() => ({ kind: "stream", pieces: [] }));
    expect((await chatStream(config(fake.url), hello)).firstTokenMs).toBeNull();
  });
});
