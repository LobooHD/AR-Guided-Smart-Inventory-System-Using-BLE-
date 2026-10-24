// What a beacon is, from its id. Every beacon in the project shares one UUID and is told apart
// by major and minor: major 1 is a tool's coin-cell beacon, major 2 a phone running the app,
// broadcasting so the receivers place the person on the room map the same way. Ids are
// "UUID:major:minor" strings end to end (see report.ts), so the kind is read off the id and
// nothing needs a lookup.

export type BeaconKind = "tool" | "person";

const PersonMajor = 2;

/** The kind of beacon an id names. Anything that isn't a phone is a tool, so an odd id still shows. */
export function kindOf(beaconId: string): BeaconKind {
  const major = Number(beaconId.split(":")[1]);
  return major === PersonMajor ? "person" : "tool";
}
