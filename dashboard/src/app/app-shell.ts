// The signed-in dashboard: the sidebar, the top bar (search, account), the banners,
// and whichever page the address names. Owns the live data for the session; pages read from it.
import { createAssistantPage } from "../assistant/assistant-page";
import type { AssistantRepo } from "../assistant/assistant-repo";
import { createChecksPage } from "../checks/checks-page";
import { needsReview, newlyNeedingReview } from "../checks/checks-model";
import type { ChecksRepo } from "../checks/checks-repo";
import type { OrdersRepo } from "../orders/orders-repo";
import { createOverviewPage } from "../dashboard/overview-page";
import type { EquipmentRepo } from "../equipment/equipment-repo";
import { createEquipmentPage } from "../equipment/equipment-page";
import { Cleanup, el } from "../lib/dom";
import { icon } from "../lib/icons";
import { LIMITS } from "../lib/schema";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { createSettingsPage } from "../settings/settings-page";
import type { PositionsRepo } from "../tracking/positions-repo";
import { createTrackingPage } from "../tracking/tracking-page";
import type { UsersRepo } from "../users/users-repo";
import { createUsersPage } from "../users/users-page";
import { createErrorBanner, createOfflineBanner, shellProblem } from "./banners";
import { createLiveData } from "./live-data";
import { NAV, SETTINGS_NAV, checksLinkLabel, newChecksText, searchPlaceholder, type NavEntry } from "./nav";
import { formatRoute, parseRoute, type Page, type Route } from "./router";
import { avatar, personName } from "./ui";
import { roleLabel } from "../lib/format";

export interface AppContext {
  me: UserProfile;
  equipment: EquipmentRepo;
  users: UsersRepo;
  /** Where the fixed receivers put the tools; absent in tests. */
  positions?: PositionsRepo;
  /** The AI assistant's heartbeat and chat; absent in tests. */
  assistant?: AssistantRepo;
  /** Maintenance checks; absent in tests. */
  checks?: ChecksRepo;
  /** Part orders drafted after checks; absent in tests. */
  orders?: OrdersRepo;
  signOut(): Promise<void>;
}

interface PageView {
  element: HTMLElement;
  update(): void;
  destroy(): void;
  route?(route: Route): void;
  search?(text: string): void;
}

export function mountApp(root: HTMLElement, ctx: AppContext): Unsubscribe {
  const cleanup = new Cleanup();
  const live = createLiveData(ctx.me, { equipment: ctx.equipment, users: ctx.users, positions: ctx.positions });
  cleanup.add(() => live.destroy());

  let route = parseRoute(location.hash);
  let page: PageView | null = null;
  let pageName: Page | null = null;
  // One search box; the users page searches people, every other page searches equipment.
  const searchText: { equipment: string; users: string } = { equipment: "", users: "" };

  function navigate(next: Partial<Route>, options: { replace?: boolean } = {}): void {
    const target: Route = { ...route, ...next };
    if (target.page !== "equipment") Object.assign(target, { tool: null, tab: "all" });
    const hash = formatRoute(target);
    if (hash === location.hash) return;
    if (options.replace) {
      history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);
      applyRoute();
    } else {
      location.hash = hash; // hashchange calls applyRoute
    }
  }

  // ---------- sidebar ----------

  const navLinks = new Map<Page, HTMLAnchorElement>();
  const navItem = ({ page, label, short, icon: iconName }: NavEntry) => {
    const text = el("span", { class: "nav-label", "aria-hidden": "true" }, el("span", { class: "nav-full" }, label), el("span", { class: "nav-short" }, short));
    const link = el("a", { href: formatRoute({ page, tool: null, tab: "all" }), class: "nav-item", "aria-label": label }, icon(iconName), text);
    navLinks.set(page, link);
    return el("li", {}, link);
  };
  const sidebar = el(
    "nav",
    { class: "sidebar", "aria-label": "Main" },
    el("a", { href: "#/dashboard", class: "brand", "aria-label": "Shelfinder dashboard home" }, el("span", { class: "brand-mark", "aria-hidden": "true" })),
    el("ul", { class: "nav" }, ...NAV.map(navItem)),
    el("ul", { class: "nav nav-bottom" }, navItem(SETTINGS_NAV)),
  );

  // ---------- top bar ----------

  const search = el("input", { id: "global-search", type: "search", autocomplete: "off", spellcheck: "false", dir: "auto", maxlength: String(LIMITS.search) });
  const searchBox = el(
    "div",
    { class: "search", role: "search" },
    el("label", { for: "global-search", class: "visually-hidden" }, "Search"),
    icon("search", "icon icon-sm search-icon"),
    search,
    el("kbd", { class: "kbd", "aria-hidden": "true" }, "Ctrl K"),
  );
  search.addEventListener("input", () => {
    const key = pageName === "users" ? "users" : "equipment";
    searchText[key] = search.value;
    // Searching equipment from another page takes you to the equipment list.
    if (key === "equipment" && pageName !== "equipment") navigate({ page: "equipment", tab: "all", tool: null });
    page?.search?.(search.value);
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && search.value !== "") {
      event.preventDefault();
      clearSearch();
    }
  });
  cleanup.listen(window, "keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      search.focus();
      search.select();
    }
  });

  function clearSearch(): void {
    search.value = "";
    searchText[pageName === "users" ? "users" : "equipment"] = "";
    page?.search?.("");
    search.focus();
  }

  const signOutButton = el("button", { type: "button", class: "icon-button", title: "Sign out", "aria-label": "Sign out" }, icon("logout"));
  signOutButton.addEventListener("click", () => {
    signOutButton.disabled = true;
    void ctx.signOut();
  });
  // The avatar opens Settings, which is how phones reach it (the tab bar has no room for it).
  const account = el(
    "div",
    { class: "account" },
    el("a", { href: formatRoute({ page: "settings", tool: null, tab: "all" }), class: "account-link", "aria-label": "Settings and account", title: "Settings" }, avatar(ctx.me.displayName, ctx.me.role, "sm")),
    el("span", { class: "account-text" }, el("span", { class: "account-name" }, personName(ctx.me.displayName)), el("span", { class: "account-role" }, roleLabel(ctx.me.role))),
    signOutButton,
  );

  const topbar = el("header", { class: "topbar" }, searchBox, account);
  const errorBanner = createErrorBanner();
  const pageHost = el("main", { id: "main", class: "page-host", tabindex: "-1" });

  // First stop for keyboard users. It focuses the page without touching the address: the app uses
  // a hash router, so following "#main" would be read as an unknown page.
  const skipLink = el("a", { href: "#main", class: "skip-link" }, "Skip to content");
  skipLink.addEventListener("click", (event) => {
    event.preventDefault();
    pageHost.focus();
  });

  root.replaceChildren(
    el(
      "div",
      { class: "shell" },
      skipLink,
      sidebar,
      el("div", { class: "workspace" }, topbar, createOfflineBanner(cleanup), errorBanner.element, pageHost),
    ),
  );

  // ---------- pages ----------

  const openTool = (id: string) => navigate({ page: "equipment", tab: "all", tool: id });

  function createPage(name: Page): PageView {
    switch (name) {
      case "dashboard":
        return createOverviewPage({ live, navigate: (r) => navigate(r) });
      case "equipment":
        return createEquipmentPage({ live, repo: ctx.equipment, initial: route, navigate, clearSearch });
      case "users":
        return createUsersPage({ live, repo: ctx.users, openTool, clearSearch });
      case "tracking":
        return createTrackingPage({ live, openTool });
      case "checks":
        return ctx.checks
          ? createChecksPage({ me: ctx.me, repo: ctx.checks, live, orders: ctx.orders })
          : { element: el("div", {}, el("h1", { tabindex: "-1" }, "Checks"), el("p", { class: "muted" }, "Checks aren't available.")), update: () => undefined, destroy: () => undefined };
      case "assistant":
        return ctx.assistant
          ? createAssistantPage({ me: ctx.me, repo: ctx.assistant })
          : { element: el("div", {}, el("h1", { tabindex: "-1" }, "Assistant"), el("p", { class: "muted" }, "The assistant isn't available.")), update: () => undefined, destroy: () => undefined };
      case "settings":
        return createSettingsPage({ me: ctx.me, signOut: () => void ctx.signOut() });
    }
  }

  function applyRoute(): void {
    route = parseRoute(location.hash);
    for (const [name, link] of navLinks) {
      if (name === route.page) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const key = route.page === "users" ? "users" : "equipment";
    search.placeholder = searchPlaceholder(route.page);
    if (search.value !== searchText[key]) search.value = searchText[key];

    if (route.page === pageName && page) {
      page.route?.(route);
      return;
    }
    page?.destroy();
    pageName = route.page;
    page = createPage(route.page);
    page.route?.(route);
    page.search?.(searchText[key]);
    page.element.classList.add("page", "page-enter");
    pageHost.replaceChildren(page.element);
    // Move focus to the new page's heading so keyboard and screen reader users land in it, unless
    // they are typing in the search box.
    if (document.activeElement !== search) page.element.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  function renderShell(): void {
    const items = live.equipment();
    const problem = shellProblem({
      equipmentLoaded: items !== null,
      equipmentError: live.equipmentError(),
      usersLoaded: live.users() !== null,
      usersError: live.usersError(),
      connectionLost: live.connectionLost(),
      browserOnline: navigator.onLine,
      lookupsFailed: live.lookupsFailed(),
    });
    if (problem) errorBanner.show(problem.message, problem.retry ? () => live.retry() : undefined);
    else errorBanner.hide();
  }

  cleanup.add(
    live.subscribe(() => {
      renderShell();
      page?.update();
    }),
  );
  // ---------- alerts for maintenance checks ----------
  // The nav shows how many checks wait for a technician, and a check that newly needs one raises
  // a notice here and, if the browser allows it, a desktop notification.
  if (ctx.checks) {
    const count = el("span", { class: "nav-count", "aria-hidden": "true" });
    count.hidden = true;
    const checksLink = navLinks.get("checks");
    checksLink?.append(count);
    const toast = el("div", { class: "toast", role: "status" });
    toast.hidden = true;
    root.querySelector(".workspace")?.prepend(toast);
    let seen: Set<string> | null = null;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    cleanup.add(() => clearTimeout(toastTimer));
    cleanup.add(
      ctx.checks.watchChecks(
        (checks) => {
          const waiting = checks.filter(needsReview);
          count.textContent = String(waiting.length);
          count.hidden = waiting.length === 0;
          checksLink?.setAttribute("aria-label", checksLinkLabel(waiting.length));
          const fresh = seen ? newlyNeedingReview(seen, checks) : [];
          seen = new Set(waiting.map((c) => c.id));
          if (fresh.length === 0) return;
          const [first] = fresh;
          const text = newChecksText(fresh.length, first ? live.equipment()?.find((t) => t.id === first.equipmentId)?.name : undefined);
          const open = el("a", { href: formatRoute({ page: "checks", tool: null, tab: "all" }) }, "Open");
          toast.replaceChildren(icon("alert", "icon icon-sm"), el("span", {}, text), open);
          toast.hidden = false;
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => (toast.hidden = true), 20_000);
          if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
            const note = new Notification("Shelfinder", { body: text, tag: "gp-checks" });
            note.onclick = () => {
              window.focus();
              navigate({ page: "checks" });
            };
          }
        },
        () => undefined,
      ),
    );
  }

  cleanup.listen(window, "hashchange", applyRoute);
  cleanup.add(() => page?.destroy());

  // Old #tool= links become the new address form.
  if (location.hash.startsWith("#tool=")) history.replaceState(history.state, "", `${location.pathname}${location.search}${formatRoute(route)}`);
  applyRoute();
  renderShell();

  return () => cleanup.run();
}
