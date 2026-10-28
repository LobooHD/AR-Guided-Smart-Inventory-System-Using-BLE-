import { createSocket } from "node:dgram";
import { describe, expect, it } from "vitest";
import { announcement, broadcastAddresses } from "./discovery.ts";

describe("discovery", () => {
  it("says what the boards parse", () => {
    expect(announcement(8787)).toBe("SHELFINDER 1 8787");
  });

  it("broadcasts on each real IPv4 network and the limited broadcast", () => {
    const v4 = (address: string, netmask: string, internal = false) => ({ address, netmask, family: "IPv4" as const, internal, mac: "", cidr: null });
    const list = broadcastAddresses({
      wifi: [v4("192.168.1.150", "255.255.255.0"), { ...v4("fe80::1", "ffff::"), family: "IPv6" as const, scopeid: 0 }],
      hotspot: [v4("172.20.10.8", "255.255.255.240")],
      loopback: [v4("127.0.0.1", "255.0.0.0", true)],
      odd: [v4("not-an-address", "255.255.255.0")],
    });
    expect(list.sort()).toEqual(["172.20.10.15", "192.168.1.255", "255.255.255.255"]);
  });

  it("reaches a listener on this machine", async () => {
    const listener = createSocket({ type: "udp4", reuseAddr: true });
    const got = new Promise<string>((resolve) => listener.on("message", (m) => resolve(m.toString())));
    await new Promise<void>((done) => listener.bind(0, "127.0.0.1", done));
    const sender = createSocket("udp4");
    sender.send(announcement(8787), listener.address().port, "127.0.0.1");
    expect(await got).toBe("SHELFINDER 1 8787");
    sender.close();
    listener.close();
  });
});
