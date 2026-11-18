// A room as the service knows it: where each receiver is, in metres from the room's origin (the
// same origin the phone's AR marker gives, so positions mean the same thing everywhere), and how
// the beacons' signal fades in it. One file per installation, see rooms.example.json.

export type Receiver = {
  id: string;
  /** Shared secret the receiver sends with every report; a report without it is dropped. */
  key: string;
  x: number;
  z: number;
  /**
   * How many dB this board hears below the others at the same distance (a board on a metal case,
   * by a door frame, or simply a weaker unit), added back before the fit. 0 or absent is "as the
   * others". Measured with the beacon resting at known spots (POST /rooms/{id}/hearing), or set by
   * hand on the setup page.
   */
  hearsLowDb?: number;
  /**
   * How high the board is fixed, in metres above the floor. Boards go above head height, so a tool
   * on a bench under one is still a couple of metres from it, and the signal says so; without
   * the height that reads as "a couple of metres across the floor". Absent: as high as the tools.
   */
  y?: number;
};

/** A tool's usual height above the floor when the room doesn't say (a bench or a shelf, metres). */
export const DefaultToolHeight = 1;

/** How far above (or below) a typical tool this board sits, in metres; 0 when its height isn't known. */
export function riseOf(room: Room, r: Receiver): number {
  return r.y === undefined ? 0 : r.y - (room.toolHeight ?? DefaultToolHeight);
}

export type SignalModel = {
  /** What a receiver reads 1 m from a beacon (dBm). -64 was measured for beacon #1 on 18 October 2026. */
  powerAt1m: number;
  /** How fast the signal fades with distance: 2 is open air, 2.5 to 3 a room with furniture. */
  exponent: number;
  /**
   * What a receiver reads 1 m from a phone (dBm). A phone's radio is not the tools' coin-cell
   * beacon, so at the same distance it reads differently; absent, the tools' value is used.
   */
  personPowerAt1m?: number;
};

export type Room = {
  id: string;
  name: string;
  /** The floor the tools are on, as a box positions are kept inside. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  receivers: Receiver[];
  model: SignalModel;
  /**
   * "auto": the boards measure the room (layout.ts) and bounds and receivers follow them, with
   * the boards taped in the corners in order (from the door looking in: r1 front-left, r2
   * front-right, r3 back-right, r4 back-left).
   * "measured" (the default): bounds and receivers are what the setup page or this file says.
   */
  layout?: "auto" | "measured";
  /** How well the auto layout fits, when it is in use (dB; under 6 is usable). */
  layoutResidualDb?: number;
  /** Where the tools usually are, in metres above the floor; DefaultToolHeight when absent. Only used with boards' heights. */
  toolHeight?: number;
};

/**
 * How loud a board reads 1 m from another board, and how fast the signal fades between boards,
 * measured once in a room whose size was taped (layout.ts calibrateBoards) and then used in
 * every room that is laid out automatically. Lives at the top of rooms.json, since it is about
 * the boards, not a room.
 */
export type BoardsModel = { powerAt1m: number; exponent: number };

export type RoomsFile = { rooms: Room[]; boards?: BoardsModel };

/** A room as anyone may see it: the same, minus the receivers' keys. */
export type PublicRoom = Omit<Room, "receivers"> & { receivers: { id: string; x: number; z: number; hearsLowDb?: number; y?: number }[] };

/**
 * What the setup page sends: the room measured and laid out at the venue. Receivers are placed, never added or removed.
 * Heights (y, toolHeight) left out keep what the room has: the page doesn't ask for them, and a save there must not drop them.
 */
export type Layout = {
  name?: string;
  bounds: Room["bounds"];
  receivers: { id: string; x: number; z: number; hearsLowDb?: number; y?: number }[];
  model?: SignalModel;
  layout?: "auto" | "measured";
  toolHeight?: number;
};

/** Heights a board can be fixed at, or a tool kept at, in metres; anything else is a typo. */
const MaxHeightMetres = 10;
const heightOk = (h: unknown) => h === undefined || (typeof h === "number" && Number.isFinite(h) && h >= 0 && h <= MaxHeightMetres);

export function publicRoom(room: Room): PublicRoom {
  return { ...room, receivers: room.receivers.map((r) => ({ id: r.id, x: r.x, z: r.z, ...(r.hearsLowDb ? { hearsLowDb: r.hearsLowDb } : {}), ...(r.y !== undefined ? { y: r.y } : {}) })) };
}

/**
 * Applies a layout to a room, in place: the tracker and the report checks hold the same room object,
 * so they see the new walls and corners from the next reading. Returns the problems found; with any,
 * the room is left exactly as it was.
 */
export function applyLayout(room: Room, layout: unknown): string[] {
  if (!layout || typeof layout !== "object") return ["the layout must be an object"];
  const l = layout as Partial<Layout>;
  const problems: string[] = [];

  if (l.name !== undefined && (typeof l.name !== "string" || l.name.trim() === "")) problems.push("name is missing");
  const b = l.bounds;
  const boxOk = !!b && [b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite) && b.minX < b.maxX && b.minZ < b.maxZ;
  if (!boxOk) problems.push("bounds must be a box with min < max");
  const m = l.model;
  if (m !== undefined && (!m || !Number.isFinite(m.powerAt1m) || m.powerAt1m >= 0 || !Number.isFinite(m.exponent) || m.exponent <= 0)) {
    problems.push("model needs powerAt1m (negative dBm) and exponent (> 0)");
  }
  // 0 from the setup page's blank field means "same as the tools", like leaving it out.
  const personPower = m?.personPowerAt1m || undefined;
  if (personPower !== undefined && (!Number.isFinite(personPower) || personPower >= 0)) problems.push("model personPowerAt1m must be negative dBm");
  if (!heightOk(l.toolHeight)) problems.push(`toolHeight must be between 0 and ${MaxHeightMetres} metres`);

  const placed = new Map<string, { x: number; z: number; hearsLowDb: number; y?: number }>();
  if (!Array.isArray(l.receivers)) {
    problems.push("receivers must be a list");
  } else {
    for (const r of l.receivers) {
      if (!r || typeof r.id !== "string" || !Number.isFinite(r.x) || !Number.isFinite(r.z)) { problems.push("receivers: each needs id, x and z"); continue; }
      const low = r.hearsLowDb ?? 0;
      if (!Number.isFinite(low) || low < -30 || low > 30) { problems.push(`receivers: ${r.id} hearsLowDb must be between -30 and 30`); continue; }
      if (!heightOk(r.y)) { problems.push(`receivers: ${r.id} y must be between 0 and ${MaxHeightMetres} metres`); continue; }
      if (!room.receivers.some((known) => known.id === r.id)) { problems.push(`receivers: ${r.id} is not a receiver of this room`); continue; }
      if (boxOk && b && (r.x < b.minX || r.x > b.maxX || r.z < b.minZ || r.z > b.maxZ)) problems.push(`receivers: ${r.id} is outside the room`);
      for (const [otherId, other] of placed) if (other.x === r.x && other.z === r.z) problems.push(`receivers: ${otherId} and ${r.id} are in the same place`);
      placed.set(r.id, { x: r.x, z: r.z, hearsLowDb: low, y: r.y });
    }
    const missing = room.receivers.filter((known) => !placed.has(known.id)).map((known) => known.id);
    if (missing.length > 0) problems.push(`receivers: every receiver needs a place (missing ${missing.join(", ")})`);
  }
  if (problems.length > 0) return problems;

  if (l.name !== undefined) room.name = l.name.trim();
  room.bounds = { minX: b!.minX, maxX: b!.maxX, minZ: b!.minZ, maxZ: b!.maxZ };
  if (m) room.model = { powerAt1m: m.powerAt1m, exponent: m.exponent, ...(personPower !== undefined ? { personPowerAt1m: personPower } : {}) };
  if (l.layout === "auto" || l.layout === "measured") room.layout = l.layout;
  if (l.toolHeight !== undefined) room.toolHeight = l.toolHeight;
  for (const r of room.receivers) {
    const p = placed.get(r.id)!;
    r.x = p.x;
    r.z = p.z;
    if (p.y !== undefined) r.y = p.y;
    if (p.hearsLowDb) r.hearsLowDb = p.hearsLowDb;
    else delete r.hearsLowDb;
  }
  return [];
}

/** Writes the rooms back as rooms.json (UTF-8, no byte-order mark), so a restart keeps the layout. */
export async function saveRooms(path: string | URL, rooms: Room[], boards?: BoardsModel): Promise<void> {
  const { writeFile, rename } = await import("node:fs/promises");
  const { fileURLToPath } = await import("node:url");
  const file = typeof path === "string" ? path : fileURLToPath(path);
  // Written beside the file and renamed over it, so a crash mid-write can't leave half a rooms.json.
  await writeFile(`${file}.tmp`, JSON.stringify({ rooms, ...(boards ? { boards } : {}) } satisfies RoomsFile, null, 2) + "\n", "utf8");
  await rename(`${file}.tmp`, file);
}

/** The boards' constants from a rooms file, when it has usable ones. */
export function boardsModelOf(data: unknown): BoardsModel | undefined {
  const b = (data as { boards?: Partial<BoardsModel> } | null)?.boards;
  if (!b || !Number.isFinite(b.powerAt1m) || b.powerAt1m! >= 0 || !Number.isFinite(b.exponent) || b.exponent! <= 0) return undefined;
  return { powerAt1m: b.powerAt1m!, exponent: b.exponent! };
}

/** Reads and checks a rooms file. Returns the problems found so a typo doesn't become a silent wrong map. */
export function validateRooms(data: unknown): { rooms: Room[]; problems: string[] } {
  const problems: string[] = [];
  const rooms: Room[] = [];
  if (!data || typeof data !== "object" || !Array.isArray((data as RoomsFile).rooms)) {
    return { rooms, problems: ["the file needs a top-level \"rooms\" list"] };
  }
  const keys = new Set<string>();
  for (const [i, room] of (data as RoomsFile).rooms.entries()) {
    const where = `rooms[${i}]`;
    if (!room || typeof room !== "object") { problems.push(`${where} is not an object`); continue; }
    if (typeof room.id !== "string" || !/^[a-z0-9-]{1,32}$/.test(room.id)) problems.push(`${where}.id must be a short lowercase id`);
    if (typeof room.name !== "string" || room.name.trim() === "") problems.push(`${where}.name is missing`);
    const b = room.bounds;
    if (!b || ![b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite) || b.minX >= b.maxX || b.minZ >= b.maxZ) {
      problems.push(`${where}.bounds must be a box with min < max`);
    }
    const m = room.model;
    if (!m || !Number.isFinite(m.powerAt1m) || m.powerAt1m >= 0 || !Number.isFinite(m.exponent) || m.exponent <= 0) {
      problems.push(`${where}.model needs powerAt1m (negative dBm) and exponent (> 0)`);
    }
    if (m?.personPowerAt1m !== undefined && (!Number.isFinite(m.personPowerAt1m) || m.personPowerAt1m >= 0)) {
      problems.push(`${where}.model.personPowerAt1m must be negative dBm`);
    }
    if (room.layout !== undefined && room.layout !== "auto" && room.layout !== "measured") problems.push(`${where}.layout must be "auto" or "measured"`);
    if (!heightOk(room.toolHeight)) problems.push(`${where}.toolHeight must be between 0 and ${MaxHeightMetres} metres`);
    if (!Array.isArray(room.receivers) || room.receivers.length < 3) {
      problems.push(`${where} needs at least three receivers to place a tool`);
    } else {
      for (const [j, r] of room.receivers.entries()) {
        const rw = `${where}.receivers[${j}]`;
        if (typeof r.id !== "string" || !/^[a-z0-9-]{1,32}$/.test(r.id)) problems.push(`${rw}.id must be a short lowercase id`);
        if (typeof r.key !== "string" || r.key.length < 16) problems.push(`${rw}.key must be at least 16 characters`);
        else if (keys.has(r.key)) problems.push(`${rw}.key is used by another receiver`);
        else keys.add(r.key);
        if (!Number.isFinite(r.x) || !Number.isFinite(r.z)) problems.push(`${rw} needs x and z in metres`);
        if (r.hearsLowDb !== undefined && (!Number.isFinite(r.hearsLowDb) || r.hearsLowDb < -30 || r.hearsLowDb > 30)) problems.push(`${rw}.hearsLowDb must be between -30 and 30`);
        if (!heightOk(r.y)) problems.push(`${rw}.y must be between 0 and ${MaxHeightMetres} metres`);
      }
    }
    if (problems.length === 0) rooms.push(room);
  }
  return { rooms, problems };
}
