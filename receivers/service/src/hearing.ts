// How each board hears, from a beacon held at known spots. Pure, so it is unit tested.
//
// The boards hearing each other can't tell this: what A hears of B against what B hears of A
// cancels each board's antenna and mounting (an antenna gains as much sending as receiving), and
// what is left is how loud a board sends against how loud it reads. So a board that sends loud
// looked like one that hears low, and its correction pushed every fix the wrong way (r4 in the
// home room, 28 October 2026). A beacon at known spots measures the hearing alone.
//
// Each reading is taken as the model's level at that distance, plus how loud the beacon was at
// that spot (a hand, a turn, a tired cell move every board at once), minus how low that board
// hears. Both are found together, and the boards' offsets are taken to sum to zero, so the
// room's 1 m level keeps its meaning.

import { DefaultToolHeight, type Room } from "./room.ts";

export type Spot = {
  /** Where the beacon was, in the room's metres. */
  x: number;
  z: number;
  /** How high it was, metres above the floor; absent, the room's tool height. */
  y?: number;
  /** Each board's typical reading of it there (dBm), by receiver id. A board that didn't hear it is left out. */
  readings: Record<string, number>;
};

export type Hearing = {
  /** dB each board hears below the others (positive = hears low), as `hearsLowDb` takes it. */
  hearsLowDb: Record<string, number>;
  /**
   * How far each board's readings stray from the model once corrected, dB (root mean square,
   * scaled up for what the fit itself soaked up: a loudness per spot and an offset per board).
   */
  residualDb: Record<string, number>;
  /** How many spots each board's offset rests on. */
  spots: Record<string, number>;
  /**
   * Whether the readings stray little enough from the model, once corrected, for the offsets to be
   * a board's hearing. Indoors a beacon reads several dB up or down from spot to spot whatever the
   * board (reflections, the beacon's own antenna, a body); when that spread is bigger than the
   * offsets, they are noise and 0 is the better guess.
   */
  consistent: boolean;
  /** Why the offsets shouldn't be applied, when they shouldn't. */
  note?: string;
};

/** At least this many spots, each heard by at least this many boards, before the offsets mean anything. */
export const MinSpots = 4;
const MinBoardsPerSpot = 3;
/** Offsets beyond this are a board in the wrong place or a broken one, not a correction. */
const MaxOffsetDb = 15;
const Rounds = 50;
/**
 * Spread (dB, root mean square) a board's corrected readings may have for its offset to count. An
 * offset of a few dB can't be told from a spread bigger than that.
 */
export const ConsistentWithinDb = 3;

/** The boards' offsets from the spots, or a problem when the spots can't give them. */
export function hearingFromSpots(room: Room, spots: Spot[]): Hearing | { problem: string } {
  const ids = room.receivers.map((r) => r.id);
  const used = spots.filter((s) => ids.filter((id) => Number.isFinite(s.readings[id])).length >= MinBoardsPerSpot);
  if (used.length < MinSpots) return { problem: `needs at least ${MinSpots} spots heard by ${MinBoardsPerSpot} or more boards` };
  for (const id of ids) {
    const n = used.filter((s) => Number.isFinite(s.readings[id])).length;
    if (n < 2) return { problem: `${id} needs readings at 2 or more spots` };
  }

  // What each board read above (positive) or below the model at each spot.
  const above = used.map((s) => {
    const out = new Map<string, number>();
    for (const r of room.receivers) {
      const rssi = s.readings[r.id];
      if (rssi === undefined || !Number.isFinite(rssi)) continue;
      const rise = r.y === undefined ? 0 : r.y - (s.y ?? room.toolHeight ?? DefaultToolHeight);
      const dist = Math.max(0.1, Math.hypot(s.x - r.x, s.z - r.z, rise));
      out.set(r.id, rssi - (room.model.powerAt1m - 10 * room.model.exponent * Math.log10(dist)));
    }
    return out;
  });

  // above = loudness at the spot - offset of the board. Alternate the two means until they settle.
  const offset = new Map(ids.map((id) => [id, 0]));
  const loudness = above.map(() => 0);
  for (let round = 0; round < Rounds; round++) {
    above.forEach((a, j) => {
      let sum = 0;
      for (const [id, e] of a) sum += e + offset.get(id)!;
      loudness[j] = sum / a.size;
    });
    for (const id of ids) {
      let sum = 0, n = 0;
      above.forEach((a, j) => {
        const e = a.get(id);
        if (e !== undefined) { sum += loudness[j]! - e; n++; }
      });
      offset.set(id, sum / n);
    }
    const mean = ids.reduce((s, id) => s + offset.get(id)!, 0) / ids.length;
    for (const id of ids) offset.set(id, offset.get(id)! - mean);
  }

  // The fit spends one loudness per spot and one offset per board (less one: they sum to zero), so
  // the plain spread of what is left reads low; with few spots, near zero on noise alone.
  const points = above.reduce((s, a) => s + a.size, 0);
  const free = points - used.length - (ids.length - 1);
  if (free < 1) return { problem: "too few readings for the boards and spots: add spots" };
  const inflate = Math.sqrt(points / free);

  const hearing: Hearing = { hearsLowDb: {}, residualDb: {}, spots: {}, consistent: true };
  for (const id of ids) {
    let sq = 0, n = 0;
    above.forEach((a, j) => {
      const e = a.get(id);
      if (e !== undefined) { sq += (e + offset.get(id)! - loudness[j]!) ** 2; n++; }
    });
    const low = Math.round(offset.get(id)!) || 0; // never -0
    hearing.hearsLowDb[id] = low;
    hearing.residualDb[id] = Math.round(Math.sqrt(sq / n) * inflate * 10) / 10;
    hearing.spots[id] = n;
    if (Math.abs(low) > MaxOffsetDb) {
      hearing.consistent = false;
      hearing.note = `${id} comes out ${low} dB off: check where it is in the layout and that it is the right board`;
    } else if (hearing.residualDb[id]! > ConsistentWithinDb && hearing.consistent) {
      hearing.consistent = false;
      hearing.note = `${id}'s readings still stray ${hearing.residualDb[id]} dB from spot to spot, more than an offset can be told from: 0 for every board is the better guess`;
    }
  }
  return hearing;
}
