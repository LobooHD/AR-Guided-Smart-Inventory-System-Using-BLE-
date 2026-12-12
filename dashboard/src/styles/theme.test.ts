// The theme's rules that are easy to break by accident, checked on the stylesheet's text. Read
// from disk: Vitest drops CSS imports, ?raw included.
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

// Comments out, so a rule can be talked about without tripping the checks.
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
const ROOT_PX = 16;

const block = (selector: string): string => {
  const at = rules.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return rules.slice(at, rules.indexOf("}", at));
};

describe("theme.css", () => {
  it("has a 16px root, so inputs don't zoom on iOS", () => {
    expect(block(":root")).toMatch(/font-size: 16px;/);
  });

  it("never sets text smaller than 13px", () => {
    // SVG labels in the room plans are in drawing units and scale with the plan, so they are left out.
    const sizes = [...rules.matchAll(/(?<!\.plan-label[^{]*\{[^}]*)font(?:-size)?:\s*(?:\d+\s+)?([\d.]+)(rem|px)/g)];
    for (const [text, value, unit] of sizes) {
      if (!value || !unit) continue;
      const px = unit === "rem" ? Number(value) * ROOT_PX : Number(value);
      expect(px, text).toBeGreaterThanOrEqual(13);
    }
    expect(block(":root")).toMatch(/--fs-xs: 0\.8125rem;/);
  });

  it("uses only the 8/12/16px radius scale and pills", () => {
    // The chat keeps two shapes of its own: the round user bubble and the round composer.
    const chatShapes = new Map([[".msg-bubble", 18], [".composer", 22]]);
    for (const match of rules.matchAll(/border-radius:\s*(\d+)px/g)) {
      const [text, value] = match;
      const selector = rules.slice(rules.lastIndexOf("}", match.index) + 1, rules.indexOf("{", rules.lastIndexOf("}", match.index))).trim();
      const allowed = chatShapes.get(selector);
      expect([4, 6, 8, 12, 16, 999, ...(allowed ? [allowed] : [])], `${selector}: ${text}`).toContain(Number(value));
    }
    expect(rules).not.toMatch(/--radius-xl|var\(--radius\)/);
  });

  it("keeps --text-3 at the contrast-checked value", () => {
    expect(block(":root")).toMatch(/--text-3: #8e9196;/);
  });

  it("uses only the 720px and 1100px breakpoints", () => {
    for (const [, kind, value] of rules.matchAll(/\((max|min)-width:\s*(\d+)px\)/g)) {
      expect(kind === "max" ? ["719", "1099"] : ["1100"]).toContain(value);
    }
  });

  it("sizes full-height boxes with dvh, keeping vh only as a fallback", () => {
    for (const match of rules.matchAll(/(min-height|max-height|height):\s*([^;]*100vh[^;]*);/g)) {
      const [, property, value] = match;
      const after = rules.slice((match.index ?? 0) + match[0].length).trimStart();
      expect(after.startsWith(`${property}: ${value?.replace("100vh", "100dvh")};`), match[0]).toBe(true);
    }
  });

  it("lets no grid minimum overflow a phone screen", () => {
    for (const [text] of rules.matchAll(/repeat\(auto-(?:fill|fit),\s*minmax\([^)]*\)/g)) {
      expect(text).toMatch(/minmax\(min\(\d+px, 100%\)/);
    }
  });

  it("styles scrollbars thin and dark, with a stable gutter", () => {
    expect(block("html")).toMatch(/scrollbar-gutter: stable;/);
    expect(rules).toMatch(/scrollbar-width: thin;/);
    for (const selector of [".chat-scroll", ".drawer-body", ".table-wrap"]) {
      expect(block(selector), selector).toMatch(/scrollbar-gutter: stable(?: both-edges)?;[\s\S]*overscroll-behavior: contain;|overscroll-behavior: contain;[\s\S]*scrollbar-gutter: stable(?: both-edges)?;/);
    }
    expect(block(".chat-nav")).toMatch(/overscroll-behavior: contain;/);
  });

  it("gives controls a 44px touch target", () => {
    expect(block("button, input, select, textarea")).toMatch(/min-height: var\(--touch-min\);/);
    expect(block(":root")).toMatch(/--touch-min: 44px;/);
    expect(block(".icon-button")).toMatch(/width: var\(--touch-min\); height: var\(--touch-min\);/);
  });

  it("gives the chat controls and People email links 44px targets in every window under 1100px, mouse or not", () => {
    const at = rules.indexOf("@media (any-pointer: coarse), (max-width: 1099px) {");
    expect(at, "the 44px block covers widths up to 1099px").toBeGreaterThan(-1);
    const body = rules.slice(at, rules.indexOf("\n}", at));
    expect(body).toMatch(/\.chat-app \.chat-icon-button, \.chat-app \.msg-action[^{]*\{ width: 44px; height: 44px; min-height: 44px; \}/);
    expect(body).toMatch(/\.chat-app \.chat-header-button[^{]*\{ min-height: 44px; \}/);
    expect(body).toMatch(/\.chat-app \.composer-send \{ width: 44px; height: 44px; min-height: 44px; \}/);
    expect(body).toMatch(/\.user-line \.quiet-link \{[^}]*min-height: 44px;/);
    expect(rules).not.toMatch(/@media \(any-pointer: coarse\), \(max-width: 719px\)/);
  });

  it("lines a reply's Copy/Retry up with its text in either direction", () => {
    expect(block(".msg-assistant .msg-actions")).toMatch(/margin-inline-start: -6px;/);
    expect(block(".msg-assistant .msg-actions")).not.toMatch(/margin-left/);
  });

  it("slides the tool sheet in from the right below 1100px: the wide panel's rise is scoped to 1100px and up", () => {
    expect(rules).toMatch(/@media \(min-width: 1100px\) \{ \.detail\.enter \{ animation: panel-in/);
    expect(rules).not.toMatch(/^\.detail\.enter \{ animation: panel-in/m);
  });

  it("has no status pill bar and no gradients on surfaces", () => {
    expect(rules).not.toMatch(/\.kpi/);
    expect(rules).not.toMatch(/\.tab-help/);
    // Only the chat's two effects may use a gradient: the "thinking" text shimmer and the fade above
    // the composer. No card, panel or tile is painted with one.
    const owners = [...rules.matchAll(/linear-gradient/g)].map((m) => {
      const open = rules.lastIndexOf("{", m.index);
      return rules.slice(rules.lastIndexOf("}", open) + 1, open).trim();
    });
    expect(owners.sort()).toEqual([".composer-wrap::before", ".shimmer"]);
  });

  it("keeps the phone tab bar clear of the home indicator", () => {
    expect(rules).toMatch(/bottom: calc\(var\(--space-sm\) \+ env\(safe-area-inset-bottom\)\)/);
    expect(rules).toMatch(/calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
  });
});
