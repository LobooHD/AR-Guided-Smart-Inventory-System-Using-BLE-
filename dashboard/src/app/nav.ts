// What the shell's navigation shows: one entry per page, with the full label (sidebar, tooltips,
// screen readers, page titles) and the short label used under the icons in the phone tab bar.
import type { IconName } from "../lib/icons";
import type { Page } from "./router";

export interface NavEntry {
  page: Page;
  label: string;
  /** Under the icon in the phone tab bar (below 720px), where six items share about 340px. */
  short: string;
  icon: IconName;
}

/** The main navigation, in order. Settings sits apart at the bottom (and behind the avatar on phones). */
export const NAV: readonly NavEntry[] = [
  { page: "dashboard", label: "Dashboard", short: "Home", icon: "grid" },
  { page: "equipment", label: "Tools", short: "Tools", icon: "shelf" },
  { page: "users", label: "People", short: "People", icon: "users" },
  { page: "tracking", label: "Map", short: "Map", icon: "pin" },
  { page: "checks", label: "Checks", short: "Checks", icon: "camera" },
  { page: "assistant", label: "Assistant", short: "Chat", icon: "chat" },
];

export const SETTINGS_NAV: NavEntry = { page: "settings", label: "Settings", short: "Settings", icon: "gear" };

/** The global search box's placeholder: the people page searches people, every other page tools. */
export const searchPlaceholder = (page: Page): string => (page === "users" ? "Search people or tools" : "Search tools or people");

/** The accessible name of the Checks link, with how many checks wait for review. */
export const checksLinkLabel = (waiting: number): string => (waiting > 0 ? `Checks, ${waiting} to review` : "Checks");

/** The notice for checks that newly need review. A tool that was removed has no name to show. */
export const newChecksText = (count: number, toolName?: string): string =>
  count === 1 ? (toolName ? `New check to review: ${toolName}.` : "New check to review.") : `${count} new checks to review.`;
