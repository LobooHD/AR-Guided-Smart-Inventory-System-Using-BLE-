import { describe, expect, it } from "vitest";
import { parseReport } from "./report.ts";
import type { Room } from "./room.ts";

const room: Room = {
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 },
  receivers: [
    { id: "r1", key: "secret-one-secret", x: 0, z: 0 },
    { id: "r2", key: "secret-two-secret", x: 6, z: 0 },
    { id: "r3", key: "secret-three-sec", x: 6, z: 8 },
  ],
  model: { powerAt1m: -64, exponent: 2.8 },
};
const beacon = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1";
const good = { receiver: "r1", key: "secret-one-secret", readings: [{ beacon, rssi: -71, n: 9 }] };

describe("parseReport", () => {
  it("takes a report from a known receiver with its key", () => {
    const result = parseReport(good, [room]);
    expect("report" in result && result.report.receiverId).toBe("r1");
    expect("room" in result && result.room.id).toBe("workshop");
  });

  it("refuses a wrong key, a missing key and an unknown receiver", () => {
    expect(parseReport({ ...good, key: "secret-two-secret" }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, key: undefined }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, receiver: "r9" }, [room])).toHaveProperty("problem");
  });

  it("refuses readings that cannot be real", () => {
    expect(parseReport({ ...good, readings: [{ beacon: "not-a-beacon", rssi: -71, n: 9 }] }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, readings: [{ beacon, rssi: 5, n: 9 }] }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, readings: [{ beacon, rssi: -71.5, n: 9 }] }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, readings: [{ beacon, rssi: -71, n: 0 }] }, [room])).toHaveProperty("problem");
    expect(parseReport({ ...good, readings: "lots" }, [room])).toHaveProperty("problem");
  });

  it("refuses junk", () => {
    expect(parseReport(null, [room])).toHaveProperty("problem");
    expect(parseReport("hello", [room])).toHaveProperty("problem");
  });
});
