// Tells the boards where the service is, so a laptop that got a new address from the Wi-Fi needs
// no reflash: every two seconds, "SHELFINDER 1 <port>" goes out as a UDP broadcast on port 8788,
// and a board that hears it reports to the sender (receivers/esp32/src/discovery.h). It is sent to
// each network's own broadcast address as well as 255.255.255.255, because Windows sends the
// latter out of one adapter only and a laptop with VirtualBox or a VPN has several.
//
// Anyone on the Wi-Fi could announce too and receive the boards' reports, keys included; that is
// the same trusted-LAN assumption the plain-HTTP reports already make (README, Security).
// DISCOVERY=0 turns it off.

import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";

export const DiscoveryPort = 8788;
const EveryMs = 2_000;

/** What the boards listen for. Keep in step with parseAnnouncement() in the firmware. */
export function announcement(httpPort: number): string {
  return `SHELFINDER 1 ${httpPort}`;
}

/** Each IPv4 network's broadcast address (address with the host bits set), plus the limited broadcast. */
export function broadcastAddresses(interfaces: Record<string, NetworkInterfaceInfo[] | undefined>): string[] {
  const out = new Set<string>(["255.255.255.255"]);
  for (const list of Object.values(interfaces)) {
    for (const i of list ?? []) {
      if (i.family !== "IPv4" || i.internal) continue;
      const a = i.address.split(".").map(Number), m = i.netmask.split(".").map(Number);
      if (a.length !== 4 || m.length !== 4 || [...a, ...m].some((v) => !Number.isInteger(v) || v < 0 || v > 255)) continue;
      out.add(a.map((v, k) => (v | (~m[k]! & 255)) & 255).join("."));
    }
  }
  return [...out];
}

/** Starts announcing; returns a function that stops it. */
export function announce(httpPort: number, log: (line: string) => void): () => void {
  const message = Buffer.from(announcement(httpPort));
  const socket: Socket = createSocket({ type: "udp4", reuseAddr: true });
  // Each failure is said once per address: one adapter going away shouldn't hide another's.
  const warned = new Set<string>();
  const warn = (key: string, line: string) => { if (!warned.has(key)) { warned.add(key); log(line); } };
  socket.on("error", (e) => warn("socket", `discovery: can't broadcast (${e.message}); boards fall back to their SERVICE_URL`));
  socket.bind(() => {
    socket.setBroadcast(true);
    log(`discovery: announcing port ${httpPort} on UDP ${DiscoveryPort} to ${broadcastAddresses(networkInterfaces()).join(", ")}`);
  });
  const send = () => {
    for (const address of broadcastAddresses(networkInterfaces())) {
      // send() throws at once on a closed socket; inside a timer that would take the service down.
      try {
        socket.send(message, DiscoveryPort, address, (e) => { if (e) warn(address, `discovery: send to ${address} failed (${e.message})`); });
      } catch (e) {
        warn(address, `discovery: send to ${address} failed (${e instanceof Error ? e.message : e})`);
      }
    }
  };
  const timer = setInterval(send, EveryMs);
  return () => { clearInterval(timer); socket.close(); };
}
