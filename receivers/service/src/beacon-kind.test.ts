import { describe, expect, it } from "vitest";
import { kindOf, twinOf, minorOf } from "./beacon-kind.ts";

const uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";

describe("kindOf", () => {
  it("calls major 1 a tool and major 2 a person", () => {
    expect(kindOf(`${uuid}:1:1`)).toBe("tool");
    expect(kindOf(`${uuid}:1:37`)).toBe("tool");
    expect(kindOf(`${uuid}:2:1`)).toBe("person");
    expect(kindOf(`${uuid}:2:4812`)).toBe("person");
  });

  it("calls major 3 a board, which is never placed", () => {
    expect(kindOf(`${uuid}:3:1`)).toBe("board");
    expect(minorOf(`${uuid}:3:4`)).toBe(4);
  });

  it("treats anything else as a tool rather than dropping it", () => {
    expect(kindOf(`${uuid}:0:1`)).toBe("tool");
    expect(kindOf(`${uuid}:9:1`)).toBe("tool");
    expect(kindOf("not-a-beacon")).toBe("tool");
    expect(minorOf("not-a-beacon")).toBe(0);
  });

  it("maps a tool's channel sets to the tool, and leaves every other id alone", () => {
    const u = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";
    expect(twinOf(`${u}:38:4`)).toEqual({ beacon: `${u}:1:4`, channel: 38 });
    expect(twinOf(`${u}:39:4`)).toEqual({ beacon: `${u}:1:4`, channel: 39 });
    expect(twinOf(`${u}:1:4`)).toEqual({ beacon: `${u}:1:4`, channel: 1 });
    expect(twinOf(`${u}:2:7`)).toEqual({ beacon: `${u}:2:7`, channel: 2 });
  });
});
