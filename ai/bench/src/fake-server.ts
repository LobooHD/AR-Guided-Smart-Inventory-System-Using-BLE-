// A stand-in for llama-server, for the tests only: it answers the chat endpoint with whatever
// the test scripts, whole or streamed, and remembers what it was sent.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type FakeReply =
  | { kind: "json"; status?: number; body: unknown }
  | { kind: "raw"; status?: number; text: string }
  | { kind: "stream"; pieces: string[]; completionTokens?: number }
  | { kind: "hang" };

export type Fake = { url: string; requests: { body: Record<string, unknown>; authorization: string | undefined }[]; close(): Promise<void> };

export function textReply(text: string): FakeReply {
  return { kind: "json", body: { choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } } };
}

export function callReply(name: string, args: unknown): FakeReply {
  return {
    kind: "json",
    body: { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
  };
}

export async function startFake(reply: (body: Record<string, unknown>) => FakeReply): Promise<Fake> {
  const requests: Fake["requests"] = [];
  const server: Server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      requests.push({ body, authorization: request.headers.authorization });
      const r = reply(body);
      if (r.kind === "hang") return;
      if (r.kind === "json") {
        response.writeHead(r.status ?? 200, { "content-type": "application/json" });
        response.end(JSON.stringify(r.body));
      } else if (r.kind === "raw") {
        response.writeHead(r.status ?? 200, { "content-type": "text/plain" });
        response.end(r.text);
      } else {
        response.writeHead(200, { "content-type": "text/event-stream" });
        for (const piece of r.pieces) response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        response.write(`data: ${JSON.stringify({ choices: [], usage: { completion_tokens: r.completionTokens ?? r.pieces.length } })}\n\n`);
        response.end("data: [DONE]\n\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
