// Which page is showing, kept in the address (#/equipment?tab=idle&tool=eq-1) so a refresh, the
// back button or a shared link opens the same view. Old links (#tool=eq-1) still open the tool.
// Pure, so it is unit tested.
import { isStatusTab, type StatusTab } from "../equipment/equipment-status";

export const PAGES = ["dashboard", "equipment", "users", "tracking", "checks", "assistant", "settings"] as const;
export type Page = (typeof PAGES)[number];

export interface Route {
  page: Page;
  /** Equipment page only: the open tool. */
  tool: string | null;
  /** Equipment page only: the status tab. */
  tab: StatusTab;
}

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
  return { page, tool: params.get("tool") || null, tab: isStatusTab(tab) ? tab : "all" };
}

export function formatRoute(route: Route): string {
  if (route.page !== "equipment") return `#/${route.page}`;
  const params = new URLSearchParams();
  if (route.tab !== "all") params.set("tab", route.tab);
  if (route.tool) params.set("tool", route.tool);
  const query = params.toString();
  return `#/equipment${query ? `?${query}` : ""}`;
}
