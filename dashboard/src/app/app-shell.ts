// The signed-in dashboard: the sidebar, the top bar (search and the account), the banners, and
// whichever page the address names. Owns the live data for the session; pages read from it.
import { createOverviewPage } from "../dashboard/overview-page";
import type { EquipmentRepo } from "../equipment/equipment-repo";
import { createEquipmentPage } from "../equipment/equipment-page";
import { Cleanup, el } from "../lib/dom";
import { NO_NAME, roleLabel } from "../lib/format";
import { icon } from "../lib/icons";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { createSettingsPage } from "../settings/settings-page";
import type { PositionsRepo } from "../tracking/positions-repo";
import { createTrackingPage } from "../tracking/tracking-page";
import type { UsersRepo } from "../users/users-repo";
import { createUsersPage } from "../users/users-page";
import { createErrorBanner, createOfflineBanner, shellProblem } from "./banners";
import { createLiveData } from "./live-data";
import { PAGE_LABELS, formatRoute, leavesView, parseRoute, type Page, type Route } from "./router";
import { createSearchBox } from "./search-box";
import { createSidebar } from "./sidebar";
import { avatar } from "./ui";
import { confirmLosingText, hasUnsavedText } from "./unsaved";

export interface AppContext {
  me: UserProfile;
  equipment: EquipmentRepo;
  users: UsersRepo;
  /** Where the fixed receivers put the tools; absent in tests. */
  positions?: PositionsRepo;
  signOut(): Promise<void>;
}

interface PageView {
  element: HTMLElement;
  update(): void;
  destroy(): void;
  route?(route: Route): void;
  search?(text: string): void;
}

/** How long typing has to pause before a search started on another page opens the tool list. */
const SEARCH_PAUSE_MS = 400;

export function mountApp(root: HTMLElement, ctx: AppContext): Unsubscribe {
  const cleanup = new Cleanup();
  const live = createLiveData(ctx.me, { equipment: ctx.equipment, users: ctx.users, positions: ctx.positions });
  cleanup.add(() => live.destroy());

  let route = parseRoute(location.hash);
  let page: PageView | null = null;
  let pageName: Page | null = null;
  // One search box; the People page searches people, every other page searches tools.
  const searchText: { equipment: string; users: string } = { equipment: "", users: "" };
  const searchKey = (name: Page | null) => (name === "users" ? "users" : "equipment");
  const searchHint = (name: Page) => (name === "users" ? "Search people" : "Search tools");

  /** Asks first when going to `target` would throw away something typed. False when the person stayed. */
  const mayLeaveFor = (target: Route): Promise<boolean> =>
    !leavesView(route, target)
      ? Promise.resolve(true)
      : target.page === route.page
        ? confirmLosingText(pageHost, "Close this tool?", "Close it")
        : confirmLosingText(pageHost, "Leave this page?", "Leave");

  /** Goes to another page, tool or tab. Resolves false when the person stayed to keep what they were writing. */
  async function navigate(next: Partial<Route>, options: { replace?: boolean } = {}): Promise<boolean> {
    const target: Route = { ...route, ...next };
    if (target.page !== "equipment") Object.assign(target, { tool: null, tab: "all" });
    const hash = formatRoute(target);
    if (hash === location.hash) return true;
    if (!(await mayLeaveFor(target))) return false;
    // Set through history, not location.hash, so this doesn't come back as a hashchange and ask twice.
    const address = `${location.pathname}${location.search}${hash}`;
    if (options.replace) history.replaceState(history.state, "", address);
    else history.pushState(null, "", address);
    applyRoute();
    return true;
  }

  // ---------- search ----------

  let searchPause: number | undefined;
  cleanup.add(() => window.clearTimeout(searchPause));
  const openToolList = () => void navigate({ page: "equipment", tab: "all", tool: null });

  const search = createSearchBox({
    onType(text) {
      searchText[searchKey(pageName)] = text;
      window.clearTimeout(searchPause);
      if (page?.search) page.search(text);
      // From a page without a list, wait for a pause (or Enter) before moving to the tools, so
      // the page doesn't jump away on the first letter.
      else if (text.trim() !== "") searchPause = window.setTimeout(openToolList, SEARCH_PAUSE_MS);
    },
    onEnter(text) {
      window.clearTimeout(searchPause);
      if (!page?.search && text.trim() !== "") openToolList();
    },
  });
  cleanup.listen(window, "keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      search.focus();
    }
  });

  function clearSearch(): void {
    searchText[searchKey(pageName)] = "";
    search.set("", searchHint(route.page));
    page?.search?.("");
    search.focus();
  }

  // ---------- account ----------

  /** Signs out, asking first when something typed would be lost. False when the person stayed. */
  async function requestSignOut(): Promise<boolean> {
    if (!(await confirmLosingText(pageHost, "Sign out?", "Sign out"))) return false;
    await ctx.signOut();
    return true;
  }

  const signOutButton = el("button", { type: "button", class: "sign-out" }, icon("logout", "icon icon-sm"), "Sign out");
  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    if (!(await requestSignOut())) signOutButton.disabled = false;
  });
  const account = el(
    "div",
    { class: "account" },
    avatar(ctx.me.displayName, ctx.me.role, "sm"),
    el("span", { class: "account-text" }, el("span", { class: "account-name", dir: "auto" }, ctx.me.displayName === NO_NAME ? "Your account" : ctx.me.displayName), el("span", { class: "account-role" }, roleLabel(ctx.me.role))),
    signOutButton,
  );

  const sidebar = createSidebar();
  const errorBanner = createErrorBanner();
  const pageHost = el("div", { class: "page-host" });

  root.replaceChildren(
    el(
      "div",
      { class: "shell" },
      sidebar.element,
      el("div", { class: "workspace" }, el("header", { class: "topbar" }, search.element, account), createOfflineBanner(cleanup), errorBanner.element, pageHost),
    ),
  );

  // Closing the tab or reloading with a half-written note asks first (the browser shows its own words).
  cleanup.listen(window, "beforeunload", (event) => {
    if (hasUnsavedText(pageHost)) event.preventDefault();
  });

  // ---------- pages ----------

  const openTool = (id: string) => void navigate({ page: "equipment", tab: "all", tool: id });

  function createPage(name: Page): PageView {
    switch (name) {
      case "dashboard":
        return createOverviewPage({ live, navigate: (r) => void navigate(r) });
      case "equipment":
        return createEquipmentPage({ live, repo: ctx.equipment, initial: route, navigate, clearSearch });
      case "users":
        return createUsersPage({ live, repo: ctx.users, openTool, clearSearch });
      case "tracking":
        return createTrackingPage({ live, openTool });
      case "settings":
        return createSettingsPage({ me: ctx.me, signOut: requestSignOut });
    }
  }

  function applyRoute(): void {
    route = parseRoute(location.hash);
    sidebar.setCurrent(route.page);
    document.title = `${PAGE_LABELS[route.page]} · Shelfinder`;
    search.set(searchText[searchKey(route.page)], searchHint(route.page));

    if (route.page === pageName && page) {
      page.route?.(route);
      return;
    }
    page?.destroy();
    pageName = route.page;
    page = createPage(route.page);
    page.route?.(route);
    page.search?.(searchText[searchKey(route.page)]);
    page.element.classList.add("page", "page-enter");
    pageHost.replaceChildren(page.element);
    // Move focus to the new page's heading so keyboard and screen reader users land in it, unless
    // they are typing in the search box.
    if (!search.hasFocus()) page.element.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  function renderShell(): void {
    const problem = shellProblem({
      equipmentLoaded: live.equipment() !== null,
      equipmentError: live.equipmentError(),
      usersLoaded: live.users() !== null,
      usersError: live.usersError(),
      connectionLost: live.connectionLost(),
      browserOnline: navigator.onLine,
      lookupsFailed: live.lookupsFailed(),
      placesFailed: live.placesFailed(),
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
  // A link in the page (the sidebar, the logo) goes through navigate when it would lose typed text.
  cleanup.listen(root, "click", (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    // A click that opens the link in a new tab or window leaves this page as it is.
    const opensElsewhere = event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey);
    if (!link || opensElsewhere || !leavesView(route, parseRoute(link.hash)) || !hasUnsavedText(pageHost)) return;
    event.preventDefault();
    void navigate(parseRoute(link.hash));
  });
  // The browser's Back and Forward buttons, or an address typed by hand: the address has already
  // changed, so staying puts the old one back.
  cleanup.listen(window, "hashchange", async () => {
    if (await mayLeaveFor(parseRoute(location.hash))) applyRoute();
    else history.replaceState(history.state, "", `${location.pathname}${location.search}${formatRoute(route)}`);
  });
  cleanup.add(() => page?.destroy());

  // Old #tool= links become the new address form.
  if (location.hash.startsWith("#tool=")) history.replaceState(history.state, "", `${location.pathname}${location.search}${formatRoute(route)}`);
  applyRoute();
  renderShell();

  return () => cleanup.run();
}
