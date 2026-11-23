// Which page is showing, kept in the address (#/equipment?tab=idle&tool=eq-1) so a refresh, the
// back button or a shared link opens the same view. Old links (#tool=eq-1) still open the tool.
// Pure, so it is unit tested.
import { isStatusTab, type StatusTab } from "../equipment/equipment-status";

export const PAGES = ["dashboard", "equipment", "users", "tracking", "settings"] as const;
export type Page = (typeof PAGES)[number];

export interface Route {
  page: Page;
  /** Equipment page only: the open tool. */
  tool: string | null;
  /** Equipment page only: the status tab. */
  tab: StatusTab;
}

/** What each page is called, in the sidebar and in the browser tab. */
export const PAGE_LABELS: Record<Page, string> = {
  dashboard: "Home",
  equipment: "Tools",
  users: "People",
  tracking: "Find",
  settings: "Settings",
};

export const HOME: Route = { page: "dashboard", tool: null, tab: "all" };

const isPage = (value: string): value is Page => (PAGES as readonly string[]).includes(value);

function decode(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value) || null;
  } catch {
    return null;
  }
}

export function parseRoute(hash: string): Route {
  if (hash.startsWith("#tool=")) return { page: "equipment", tool: decode(hash.slice(6)), tab: "all" };
  const match = /^#\/([a-z]+)(?:\?(.*))?$/.exec(hash);
  if (!match || !match[1] || !isPage(match[1])) return HOME;
  const page = match[1];
  if (page !== "equipment") return { page, tool: null, tab: "all" };
  const params = new URLSearchParams(match[2] ?? "");
  const tab = params.get("tab");
  // The Offline tab is no longer shown (nothing records it yet), so an old link to it opens All.
  return { page, tool: params.get("tool") || null, tab: isStatusTab(tab) && tab !== "offline" ? tab : "all" };
}

/**
 * True when going from one address to the other takes away the page or the open tool, and with it
 * anything being typed there. Changing only the tab keeps both.
 */
export const leavesView = (from: Route, to: Route): boolean => from.page !== to.page || from.tool !== to.tool;

export function formatRoute(route: Route): string {
  if (route.page !== "equipment") return `#/${route.page}`;
  const params = new URLSearchParams();
  if (route.tab !== "all") params.set("tab", route.tab);
  if (route.tool) params.set("tool", route.tool);
  const query = params.toString();
  return `#/equipment${query ? `?${query}` : ""}`;
}
