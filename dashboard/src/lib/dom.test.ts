// The DOM builder's safety net, tested without a browser: assertSafeAttribute is what el() calls
// for every attribute before it touches the page.
import { describe, expect, it } from "vitest";
import { Cleanup, assertSafeAttribute } from "./dom";

describe("assertSafeAttribute", () => {
  it("allows ordinary attributes", () => {
    const ordinary: [string, string][] = [["class", "badge good"], ["aria-label", "Close"], ["href", "https://example.com"], ["data-id", "x"]];
    for (const [name, value] of ordinary) {
      expect(() => assertSafeAttribute(name, value)).not.toThrow();
    }
  });

  it("refuses event handler attributes, whatever their case", () => {
    for (const name of ["onclick", "onError", "ONMOUSEOVER"]) {
      expect(() => assertSafeAttribute(name, "alert(1)")).toThrow(/would run code/);
    }
  });

  it("refuses inline styles and srcdoc", () => {
    expect(() => assertSafeAttribute("style", "color:red")).toThrow(/Content-Security-Policy/);
    expect(() => assertSafeAttribute("srcdoc", "<script>alert(1)</script>")).toThrow();
  });

  it("refuses script URLs, including the obfuscated ones browsers still run", () => {
    // eslint-disable-next-line no-script-url -- these are the attack inputs under test
    const attacks = ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>", "vbscript:x"];
    for (const url of attacks) {
      expect(() => assertSafeAttribute("href", url)).toThrow(/unsafe URL/);
    }
  });
});

describe("Cleanup", () => {
  it("runs every step once, newest first, even if one throws", () => {
    const order: string[] = [];
    const cleanup = new Cleanup();
    cleanup.add(() => order.push("first"));
    cleanup.add(() => {
      throw new Error("boom");
    });
    cleanup.add(() => order.push("last"));
    const quiet = console.error;
    console.error = () => undefined;
    try {
      cleanup.run();
      cleanup.run();
    } finally {
      console.error = quiet;
    }
    expect(order).toEqual(["last", "first"]);
  });

  it("removes the event listeners it added", () => {
    const target = new EventTarget();
    let calls = 0;
    const cleanup = new Cleanup();
    cleanup.listen(target, "ping", () => calls++);
    target.dispatchEvent(new Event("ping"));
    cleanup.run();
    target.dispatchEvent(new Event("ping"));
    expect(calls).toBe(1);
  });
});
