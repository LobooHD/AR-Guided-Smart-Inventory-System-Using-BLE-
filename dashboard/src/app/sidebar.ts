// The main navigation: a labelled list down the side on a computer, a bar along the bottom on a
// phone. Every item shows its name, so nobody has to guess what an icon means.
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import { PAGE_LABELS, formatRoute, type Page } from "./router";

const NAV: { page: Page; icon: IconName }[] = [
  { page: "dashboard", icon: "grid" },
  { page: "equipment", icon: "shelf" },
  { page: "users", icon: "users" },
  { page: "tracking", icon: "pin" },
  { page: "settings", icon: "gear" },
];

export interface Sidebar {
  element: HTMLElement;
  setCurrent(page: Page): void;
}

export function createSidebar(): Sidebar {
  const links = new Map<Page, HTMLAnchorElement>();
  const items = NAV.map((n) => {
    const link = el("a", { href: formatRoute({ page: n.page, tool: null, tab: "all" }), class: "nav-item" }, icon(n.icon), el("span", { class: "nav-label" }, PAGE_LABELS[n.page]));
    links.set(n.page, link);
    return el("li", { class: n.page === "settings" ? "nav-last" : "" }, link);
  });
  const element = el(
    "nav",
    { class: "sidebar", "aria-label": "Main" },
    el("a", { href: "#/dashboard", class: "brand", "aria-label": "Shelfinder, go to Home" }, el("span", { class: "brand-mark", "aria-hidden": "true" }), el("span", { class: "brand-name", "aria-hidden": "true" }, "Shelfinder")),
    el("ul", { class: "nav" }, ...items),
  );
  return {
    element,
    setCurrent(page) {
      for (const [name, link] of links) {
        if (name === page) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      }
    },
  };
}
