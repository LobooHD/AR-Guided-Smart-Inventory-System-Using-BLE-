// What a beacon is, from its id. Every beacon in the project shares one UUID and is told apart
// by major and minor: major 1 is a tool's coin-cell beacon, major 2 a phone running the app,
// broadcasting so the receivers place the person on the room map the same way. Ids are
// "UUID:major:minor" strings end to end (see report.ts), so the kind is read off the id and
// nothing needs a lookup. Major 3 is a receiver board itself (minor = its number), heard by the
// other boards so the room's size can be worked out from the boards alone (layout.ts); a board
// is never placed as a tool.

export type BeaconKind = "tool" | "person" | "board";

const PersonMajor = 2;
const BoardMajor = 3;

/** The kind of beacon an id names. Anything that isn't a phone or a board is a tool, so an odd id still shows. */
export function kindOf(beaconId: string): BeaconKind {
  const major = Number(beaconId.split(":")[1]);
  return major === PersonMajor ? "person" : major === BoardMajor ? "board" : "tool";
}

/** The minor of an id, which for a board is its number ("r2" -> 2). */
export function minorOf(beaconId: string): number {
  return Number(beaconId.split(":")[2]) || 0;
}
