// Where a tool is, from how strongly each fixed receiver hears its beacon. Pure, so it is unit
// tested without hardware.
//
// Each receiver's signal gives a rough distance (the same log-distance model the phone uses).
// A point is then found whose distances to the receivers best match, starting from a weighted
// centre and improving it a few steps (Gauss-Newton). Signal strength indoors is noisy, so the
// answer comes with a confidence: how well the distances agree, and how many receivers heard the
// beacon. Expect 1 to 3 m; the antenna-array receivers (ADR-0006) are the way to half a metre.
//
// A person's phone is placed the same way as a tool, with its own 1 m reading when the room has
// one (a phone's radio is not a coin-cell beacon).

import type { BeaconKind } from "./beacon-kind.ts";
import type { Room, SignalModel } from "./room.ts";

export type Heard = {
  receiverId: string;
  /** Signal over the last second or two (dBm), already smoothed by the receiver. */
  rssi: number;
};

export type Position = {
  /** What was placed: a tool's beacon or a person's phone. */
  kind: BeaconKind;
  x: number;
  z: number;
  /** 0 to 1: how much to trust it. Under about 0.3 the tool is "somewhere in the room". */
  confidence: number;
  /** How many receivers the estimate rests on. */
  receivers: number;
  /** Typical disagreement between the fitted point and the receivers' distances (m). */
  residualMetres: number;
};

const MinReceivers = 3;
const Steps = 12;

/** The 1 m reading for this kind of beacon: a phone's own when the room has measured one. */
export function powerAt1mFor(model: SignalModel, kind: BeaconKind): number {
  return kind === "person" && model.personPowerAt1m !== undefined ? model.personPowerAt1m : model.powerAt1m;
}

/** Metres from a receiver for one reading, 0.1 to 40. */
export function estimateDistance(rssi: number, model: SignalModel, kind: BeaconKind = "tool"): number {
  const metres = Math.pow(10, (powerAt1mFor(model, kind) - rssi) / (10 * model.exponent));
  return Math.min(40, Math.max(0.1, metres));
}

/** The best point for these readings, or null when fewer than three receivers heard the beacon. */
export function locate(room: Room, heard: Heard[], kind: BeaconKind = "tool"): Position | null {
  const powerAt1m = powerAt1mFor(room.model, kind);
  // A board known to hear low gets its dB back before its distance is worked out.
  const points = heard
    .map((h) => {
      const r = room.receivers.find((rc) => rc.id === h.receiverId);
      const rssi = h.rssi + (r?.hearsLowDb ?? 0);
      return { r, d: estimateDistance(rssi, room.model, kind), rssi };
    })
    .filter((p): p is { r: NonNullable<typeof p.r>; d: number; rssi: number } => p.r !== undefined);
  if (points.length < MinReceivers) return null;

  // Start at the centre weighted towards the receivers that hear it best.
  let x = 0, z = 0, wsum = 0;
  for (const { r, d } of points) {
    const w = 1 / (d * d);
    x += r.x * w; z += r.z * w; wsum += w;
  }
  x /= wsum; z /= wsum;

  // Then pull the point until its distance to each receiver matches that receiver's estimate.
  // Near receivers are trusted more: their distance is better known (noise is in dB, so metres
  // of error grow with distance).
  for (let step = 0; step < Steps; step++) {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    for (const { r, d } of points) {
      const dx = x - r.x, dz = z - r.z;
      const dist = Math.max(0.05, Math.hypot(dx, dz));
      const ux = dx / dist, uz = dz / dist;
      const w = 1 / Math.max(0.5, d);
      const e = d - dist;
      a11 += w * ux * ux; a12 += w * ux * uz; a22 += w * uz * uz;
      b1 += w * ux * e; b2 += w * uz * e;
    }
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-9) break;
    const sx = (a22 * b1 - a12 * b2) / det;
    const sz = (a11 * b2 - a12 * b1) / det;
    // Never jump more than a metre a step; the model is only roughly right.
    const len = Math.hypot(sx, sz);
    const k = len > 1 ? 1 / len : 1;
    x += sx * k; z += sz * k;
    if (len < 0.01) break;
  }

  const { bounds } = room;
  x = Math.min(bounds.maxX, Math.max(bounds.minX, x));
  z = Math.min(bounds.maxZ, Math.max(bounds.minZ, z));

  // How well the readings agree, scored in dB: what each receiver should hear from the fitted
  // point against what it did hear. Metres would mislead here: in a room where the signal fades
  // slowly, a few dB of noise is metres of distance, yet the point can still be right.
  let sqMetres = 0, sqDb = 0;
  for (const { r, d, rssi } of points) {
    const dist = Math.hypot(x - r.x, z - r.z);
    const e = dist - d;
    sqMetres += e * e;
    const expected = powerAt1m - 10 * room.model.exponent * Math.log10(Math.max(0.1, dist));
    sqDb += (rssi - expected) ** 2;
  }
  const residual = Math.sqrt(sqMetres / points.length);
  const residualDb = Math.sqrt(sqDb / points.length);
  // A few dB of disagreement is normal indoors; twelve means the room is lying to us.
  const agreement = Math.max(0, 1 - residualDb / 12);
  const coverage = Math.min(1, points.length / 4);
  return { kind, x, z, confidence: round(agreement * coverage), receivers: points.length, residualMetres: round(residual) };
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
