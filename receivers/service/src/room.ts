// A room as the service knows it: where each receiver is, in metres from the room's origin (the
// same origin the phone's AR marker gives, so positions mean the same thing everywhere), and how
// the beacons' signal fades in it. One file per installation, see rooms.example.json.

export type Receiver = {
  id: string;
  /** Shared secret the receiver sends with every report; a report without it is dropped. */
  key: string;
  x: number;
  z: number;
};

export type SignalModel = {
  /** What a receiver reads 1 m from a beacon (dBm). -64 was measured for beacon #1 on 18 October 2026. */
  powerAt1m: number;
  /** How fast the signal fades with distance: 2 is open air, 2.5 to 3 a room with furniture. */
  exponent: number;
};

export type Room = {
  id: string;
  name: string;
  /** The floor the tools are on, as a box positions are kept inside. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  receivers: Receiver[];
  model: SignalModel;
};

export type RoomsFile = { rooms: Room[] };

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
      }
    }
    if (problems.length === 0) rooms.push(room);
  }
  return { rooms, problems };
}
