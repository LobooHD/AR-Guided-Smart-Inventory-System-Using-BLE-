// Find a tool: where the room sensors last placed each tool, drawn on the room plans (ADR 0006),
// then how to walk to one with the Shelfinder phone app, and the tag and storage place on record
// for each tool. The dashboard itself never scans anything: the positions come from the locating
// service.
//
// There is no "Open the app" button on purpose: the phone app registers no link a browser could
// launch, so the page says to open it instead of offering a button that can't work.
import type { LiveData } from "../app/live-data";
import { iconTile, pageHeader } from "../app/ui";
import { el } from "../lib/dom";
import { createPositionsSection } from "./positions-section";
import { createTagsSection } from "./tags-section";

export interface TrackingPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const STEPS = [
  "Open Shelfinder on your phone.",
  "Choose the tool and tap Find.",
  "Walk to the dot on the map. When you are close, hold the phone next to the tool.",
];

/** How often the page redraws by itself, so "40 seconds ago" keeps moving with no new data. */
const REFRESH_MS = 5000;

export function createTrackingPage(ctx: { live: LiveData; openTool(id: string): void }): TrackingPage {
  const positions = createPositionsSection(ctx);
  const tags = createTagsSection(ctx);
  const ticker = window.setInterval(() => positions.render(), REFRESH_MS);

  const element = el(
    "div",
    { class: "page-tracking" },
    pageHeader("Find a tool", "See where each tool was last seen."),
    positions.element,
    el(
      "section",
      { class: "panel hero", "aria-labelledby": "phone-title" },
      iconTile("pin", "icon-tile-xl"),
      el(
        "div",
        { class: "hero-text" },
        el("h2", { id: "phone-title" }, "Find a tool with the Shelfinder phone app"),
        el("p", { class: "muted" }, "The app shows the same map and leads you to the tool."),
        el("details", { class: "how-to" }, el("summary", {}, "Show me how"), el("ol", { class: "steps" }, ...STEPS.map((step) => el("li", {}, step)))),
      ),
    ),
    tags.element,
  );

  function render(): void {
    positions.render();
    tags.render();
  }

  render();
  return { element, update: render, destroy: () => window.clearInterval(ticker) };
}
