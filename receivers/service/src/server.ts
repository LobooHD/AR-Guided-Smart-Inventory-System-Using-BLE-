// The HTTP side: receivers POST their reports here; GET /positions shows what the service thinks,
// for setting a room up. Plain Node, no framework: two routes don't need one.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { parseReport } from "./report.ts";
import type { Room } from "./room.ts";
import type { Tracker } from "./track.ts";

const MaxBodyBytes = 16 * 1024;

export type ServerOptions = {
  rooms: Room[];
  tracker: Tracker;
  /** Called after every accepted report; the receiver's last-seen time lives here. */
  onReport?: (receiverId: string, at: number) => void;
  log?: (line: string) => void;
};

export function makeServer(options: ServerOptions): Server {
  const log = options.log ?? (() => {});
  return createServer(async (req, res) => {
    try {
      if (req.method === "POST" && req.url === "/report") return await report(req, res);
      if (req.method === "GET" && req.url === "/positions") return json(res, 200, options.tracker.tick(Date.now()));
      if (req.method === "GET" && req.url === "/readings") return json(res, 200, options.tracker.heard(Date.now()));
      if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true });
      json(res, 404, { error: "not found" });
    } catch (e) {
      log(`request failed: ${e instanceof Error ? e.message : String(e)}`);
      json(res, 500, { error: "failed" });
    }
  });

  async function report(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req);
    if (body === null) return json(res, 413, { error: "too large" });
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { return json(res, 400, { error: "bad json" }); }
    const result = parseReport(parsed, options.rooms);
    if ("problem" in result) {
      log(`report refused from ${req.socket.remoteAddress}: ${result.problem}`);
      // One answer for every refusal, so a stranger learns nothing about ids or keys.
      return json(res, 403, { error: "refused" });
    }
    const now = Date.now();
    options.tracker.add(result.room.id, result.report.receiverId, result.report.readings, now);
    options.onReport?.(result.report.receiverId, now);
    json(res, 200, { ok: true });
  }
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MaxBodyBytes) { req.destroy(); resolve(null); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}
