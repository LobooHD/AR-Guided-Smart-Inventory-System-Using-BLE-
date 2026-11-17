// The HTTP side: receivers POST their reports here; GET /positions shows what the service thinks,
// for setting a room up; GET /setup is the page where a room is measured and laid out at the
// venue (PUT /rooms/:id is what it saves to). Plain Node, no framework: a few routes don't need one.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { kindOf, minorOf } from "./beacon-kind.ts";
import { hearingFromSpots, type Spot } from "./hearing.ts";
import type { LayoutFitter } from "./layout.ts";
import { parseReport } from "./report.ts";
import { applyLayout, publicRoom, type Room } from "./room.ts";
import { setupPageHtml } from "./setup-page.ts";
import type { Tracker } from "./track.ts";

const MaxBodyBytes = 16 * 1024;

export type ServerOptions = {
  rooms: Room[];
  tracker: Tracker;
  /** Gets what each board heard of the other boards, for the room's own measurement. */
  layoutFitter?: LayoutFitter;
  /** What the boards say the rooms look like right now, for GET /layout. */
  layoutStatus?: () => unknown;
  /** Called after every accepted report; the receiver's last-seen time lives here. */
  onReport?: (receiverId: string, at: number) => void;
  /** Called after a room's layout changed, to save it and tell the dashboard. */
  onRoomsChanged?: (rooms: Room[]) => Promise<void>;
  log?: (line: string) => void;
  /** The service's time (service-clock.ts). The time of day when left out, for tests. */
  now?: () => number;
};

export function makeServer(options: ServerOptions): Server {
  const log = options.log ?? (() => {});
  const clock = options.now ?? Date.now;
  return createServer(async (req, res) => {
    try {
      if (req.method === "POST" && req.url === "/report") return await report(req, res);
      // Without a phone's track: nothing that reads this route uses it (the setup page draws the
      // dots). It is no secret either way: every signed-in user can read it from Firestore.
      if (req.method === "GET" && req.url === "/positions") return json(res, 200, options.tracker.current().map(({ track: _track, ...position }) => position));
      if (req.method === "GET" && req.url === "/readings") return json(res, 200, options.tracker.heard(clock()));
      if (req.method === "GET" && req.url === "/layout") return json(res, 200, options.layoutStatus?.() ?? []);
      if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true });
      // Setting a room up is done from the laptop the service runs on; the rest of the Wi-Fi can't move the walls.
      if (req.url === "/setup" || req.url === "/rooms" || req.url?.startsWith("/rooms/")) {
        if (!fromThisMachine(req)) return json(res, 403, { error: "setup is only available from the laptop running the service" });
        if (req.method === "GET" && req.url === "/setup") return html(res, setupPageHtml());
        if (req.method === "GET" && req.url === "/rooms") return json(res, 200, options.rooms.map(publicRoom));
        if (req.method === "POST" && req.url.startsWith("/rooms/") && req.url.endsWith("/hearing")) {
          return await hearing(req, res, decodeURIComponent(req.url.slice("/rooms/".length, -"/hearing".length)));
        }
        if (req.method === "PUT" && req.url.startsWith("/rooms/")) return await layout(req, res, decodeURIComponent(req.url.slice("/rooms/".length)));
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      log(`request failed: ${e instanceof Error ? e.message : String(e)}`);
      json(res, 500, { error: "failed" });
    }
  });

  async function layout(req: IncomingMessage, res: ServerResponse, roomId: string): Promise<void> {
    const room = options.rooms.find((r) => r.id === roomId);
    if (!room) return json(res, 404, { error: "no such room" });
    const body = await readBody(req);
    if (body === null) return json(res, 413, { error: "too large" });
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { return json(res, 400, { error: "bad json" }); }
    const problems = applyLayout(room, parsed);
    if (problems.length > 0) return json(res, 400, { error: "bad layout", problems });
    log(`room ${room.id} laid out: ${room.bounds.maxX - room.bounds.minX} x ${room.bounds.maxZ - room.bounds.minZ} m, ${room.receivers.map((r) => `${r.id} at (${r.x}, ${r.z})`).join(", ")}`);
    await options.onRoomsChanged?.(options.rooms);
    json(res, 200, publicRoom(room));
  }

  // How each board hears, from a beacon resting at known spots: { spots: [{ x, z, y?, readings: { r1: -61, ... } }], apply?, force? }.
  // Without "apply": true it only answers what it found, so the numbers can be looked at first; it
  // won't save offsets the spots can't back ("consistent": false) unless "force": true.
  async function hearing(req: IncomingMessage, res: ServerResponse, roomId: string): Promise<void> {
    const room = options.rooms.find((r) => r.id === roomId);
    if (!room) return json(res, 404, { error: "no such room" });
    const body = await readBody(req);
    if (body === null) return json(res, 413, { error: "too large" });
    let parsed: { spots?: unknown; apply?: unknown; force?: unknown };
    try { parsed = JSON.parse(body); } catch { return json(res, 400, { error: "bad json" }); }
    const spots = parsed?.spots;
    const { bounds } = room;
    const spotOk = (s: unknown): s is Spot => {
      const t = s as Spot;
      if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z) || (t.y !== undefined && !(Number.isFinite(t.y) && t.y >= 0 && t.y <= 5))) return false;
      // A swapped x and z lands outside the room more often than not.
      if (t.x < bounds.minX || t.x > bounds.maxX || t.z < bounds.minZ || t.z > bounds.maxZ) return false;
      if (!t.readings || typeof t.readings !== "object" || Object.keys(t.readings).length === 0) return false;
      return Object.entries(t.readings).every(([id, v]) => room.receivers.some((r) => r.id === id) && Number.isFinite(v) && v < 0 && v > -120);
    };
    if (!Array.isArray(spots) || spots.length > 50 || !spots.every(spotOk)) {
      return json(res, 400, { error: "spots must be a list of { x, z, y?, readings: { receiverId: dBm } }, inside the room, by this room's receivers" });
    }
    if ((parsed.apply !== undefined && typeof parsed.apply !== "boolean") || (parsed.force !== undefined && typeof parsed.force !== "boolean")) {
      return json(res, 400, { error: "apply and force are true or false" });
    }
    const found = hearingFromSpots(room, spots);
    if ("problem" in found) return json(res, 400, { error: found.problem });
    if (parsed.apply === true && !found.consistent && parsed.force !== true) {
      return json(res, 409, { ...found, applied: false, error: `not applied: ${found.note}; "force": true saves them anyway` });
    }
    if (parsed.apply === true) {
      for (const r of room.receivers) {
        const low = found.hearsLowDb[r.id] ?? 0;
        if (low) r.hearsLowDb = low;
        else delete r.hearsLowDb;
      }
      log(`room ${room.id} hearing from ${spots.length} spots: ${room.receivers.map((r) => `${r.id} ${r.hearsLowDb ?? 0} dB`).join(", ")}`);
      await options.onRoomsChanged?.(options.rooms);
    }
    json(res, 200, { ...found, applied: parsed.apply === true });
  }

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
    const now = clock();
    options.tracker.add(result.room.id, result.report.receiverId, result.report.readings, now);
    for (const r of result.report.readings) {
      if (kindOf(r.beacon) === "board") options.layoutFitter?.add(result.report.receiverId, minorOf(r.beacon), r.rssi, now);
    }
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

function html(res: ServerResponse, body: string): void {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

function fromThisMachine(req: IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}
