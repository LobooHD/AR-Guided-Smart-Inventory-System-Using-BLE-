// The maintenance checks page (the HoD's workflow): photos of tools that someone checked, the
// assistant's label, and the note a technician writes. The label is a suggestion; it never
// changes a tool's condition. Also where a technician sets each tool's reference photo and
// maintenance instructions. "Send a check" is a test tool and only exists in development builds.
import type { LiveData } from "../app/live-data";
import { badge, emptyState, errorState, loadingState, pageHeader } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { formatWhen } from "../lib/format";
import type { UserProfile } from "../lib/types";
import { CHECK_LIMITS, findingOf, instructionsProblem, labelOf, needsReview, newestFirst, noteProblem, type Check, type Reference } from "./checks-model";
import type { ChecksRepo } from "./checks-repo";
import type { OrdersRepo } from "../orders/orders-repo";
import { createOrderSection, createOrdersList, type OrdersView } from "../orders/orders-section";
import { photoUrl, shrinkPhoto } from "./photo";

export interface ChecksPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

type Filter = "review" | "all" | "orders";

/** Builds an <img> for photo bytes and remembers its address so it can be released. */
class Photos {
  private readonly urls = new Set<string>();
  img(bytes: Uint8Array | null, alt: string, className: string): HTMLElement {
    if (!bytes) return el("div", { class: `${className} photo-missing muted small` }, "No photo");
    const url = photoUrl(bytes);
    this.urls.add(url);
    const img = el("img", { src: url, alt, class: className, loading: "lazy" });
    // Bytes that aren't a picture the browser can show: a sentence instead of the broken-image icon.
    img.addEventListener("error", () => img.replaceWith(el("div", { class: `${className} photo-missing muted small`, role: "img", "aria-label": alt }, "Photo can't be shown")), { once: true });
    return img;
  }
  release(): void {
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}

/** orders: part orders; absent in tests, then the page has no orders tab and no orders under checks. */
export function createChecksPage(ctx: { me: UserProfile; repo: ChecksRepo; live: LiveData; orders?: OrdersRepo }): ChecksPage {
  const cleanup = new Cleanup();
  let checks: Check[] | null = null;
  let checksError: unknown = null;
  let references = new Map<string, Reference>();
  let filter: Filter = "review";
  // Cards are kept by check, so a note being typed survives other checks arriving.
  const cards = new Map<string, { key: string; element: HTMLElement; photos: Photos }>();
  // The part order under a check lives apart from its card, so parts being edited survive the card
  // being redrawn when the check changes.
  const orderViews = new Map<string, OrdersView>();
  let ordersList: OrdersView | null = null;
  function orderFor(c: Check): HTMLElement | null {
    // The rules let the assistant draft an order only for a check that needs a look.
    if (!ctx.orders || c.state === "pending" || c.verdict !== "attention") return null;
    let view = orderViews.get(c.id);
    if (!view) {
      view = createOrderSection({ repo: ctx.orders, me: ctx.me, inspectionId: c.id });
      orderViews.set(c.id, view);
    }
    return view.element;
  }
  function dropOrder(id: string): void {
    orderViews.get(id)?.destroy();
    orderViews.delete(id);
  }

  const toolName = (id: string) => ctx.live.equipment()?.find((t) => t.id === id)?.name ?? "Removed tool";
  const tools = () => [...(ctx.live.equipment() ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  // ---------- the list of checks ----------

  const filterButtons = new Map<Filter, HTMLButtonElement>();
  const filterBar = el(
    "div",
    { class: ctx.orders ? "segmented segmented-3" : "segmented", role: "group", "aria-label": "Which checks" },
    ...(ctx.orders ? (["review", "all", "orders"] as const) : (["review", "all"] as const)).map((f) => {
      const button = el("button", { type: "button", class: "segment" }, f === "review" ? "Needs review" : f === "all" ? "All checks" : "Part orders");
      button.addEventListener("click", () => {
        filter = f;
        renderList();
      });
      filterButtons.set(f, button);
      return button;
    }),
  );
  const list = el("div", { class: "check-list", "aria-live": "polite" });

  function cardFor(c: Check): HTMLElement {
    const key = JSON.stringify([c.state, c.verdict, c.aiSaw, c.note, c.reviewedByName, c.reviewedAt?.getTime() ?? null, c.photo?.length ?? 0, toolName(c.equipmentId)]);
    const old = cards.get(c.id);
    if (old && old.key === key) return old.element;
    old?.photos.release();
    const photos = new Photos();
    const label = labelOf(c);

    const noteInput = el("textarea", { id: `note-${c.id}`, rows: "2", maxlength: String(CHECK_LIMITS.note), placeholder: "What you found and what you did", dir: "auto" });
    noteInput.value = c.note;
    const save = el("button", { type: "submit", class: "primary" }, c.state === "reviewed" ? "Update note" : "Save note");
    const problem = el("p", { class: "error small", role: "alert" });
    problem.hidden = true;
    const noteForm = el(
      "form",
      { class: "check-note-form", novalidate: "" },
      el("label", { for: `note-${c.id}` }, "Technician's note"),
      noteInput,
      el("div", { class: "actions" }, save),
      problem,
    );
    noteForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const wrong = noteProblem(noteInput.value);
      problem.textContent = wrong ?? "";
      problem.hidden = wrong === null;
      if (wrong) return;
      save.disabled = true;
      ctx.repo
        .review(ctx.me, c.id, noteInput.value)
        .catch((error: unknown) => {
          problem.textContent = `Not saved. ${friendlyError(error)}`;
          problem.hidden = false;
        })
        .finally(() => {
          save.disabled = false;
        });
    });

    const element = el(
      "article",
      { class: `panel check-card check-${c.verdict ?? "pending"}`, "aria-label": `Check of ${toolName(c.equipmentId)}` },
      photos.img(c.photo, `Photo of ${toolName(c.equipmentId)} sent for the check`, "check-photo"),
      el(
        "div",
        { class: "check-body" },
        el("div", { class: "check-title" }, el("h2", { dir: "auto" }, toolName(c.equipmentId)), badge(label.text, label.tone)),
        findingOf(c) ? // The finding is the point of the card: it always wraps, never cut short.
        el("p", { class: "check-ai-text", dir: "auto" }, findingOf(c)) : null,
        c.state === "reviewed" ? el("p", { class: "muted small" }, `Note by ${c.reviewedByName} · ${formatWhen(c.reviewedAt)}`) : null,
        c.state === "pending" ? null : noteForm,
        orderFor(c),
      ),
    );
    cards.set(c.id, { key, element, photos });
    return element;
  }

  function updateReviewCount(): void {
    const reviewCount = checks?.filter(needsReview).length ?? 0;
    const reviewButton = filterButtons.get("review");
    if (reviewButton) reviewButton.textContent = reviewCount ? `Needs review (${reviewCount})` : "Needs review";
  }

  function renderList(): void {
    for (const [f, button] of filterButtons) button.setAttribute("aria-pressed", String(f === filter));
    if (filter === "orders" && ctx.orders) {
      ordersList ??= createOrdersList({ repo: ctx.orders, me: ctx.me });
      if (list.firstChild !== ordersList.element || list.childNodes.length !== 1) list.replaceChildren(ordersList.element);
      updateReviewCount();
      return;
    }
    if (checksError) {
      list.replaceChildren(errorState("checks", checksError));
      return;
    }
    if (checks === null) {
      list.replaceChildren(loadingState("Loading…"));
      return;
    }
    const shown = newestFirst(filter === "review" ? checks.filter(needsReview) : checks);
    updateReviewCount();
    // Release the photos of cards no longer shown.
    const keep = new Set(shown.map((c) => c.id));
    for (const [id, card] of cards) {
      if (!keep.has(id)) {
        card.photos.release();
        cards.delete(id);
      }
    }
    for (const id of [...orderViews.keys()]) if (!keep.has(id)) dropOrder(id);
    if (shown.length === 0) {
      list.replaceChildren(
        filter === "review"
          ? emptyState("check", "Nothing to review", "You're all caught up.")
          : emptyState("camera", "No checks yet", "Checks sent from the phone show up here."),
      );
      return;
    }
    list.replaceChildren(...shown.map(cardFor));
  }

  // ---------- reference photos and sending a check ----------

  const refPhotos = new Photos();
  const refTool = el("select", { id: "ref-tool" });
  const refCurrent = el("div", { class: "ref-current" });
  const refFile = el("input", { id: "ref-photo", type: "file", accept: "image/*" });
  const refText = el("textarea", { id: "ref-instructions", rows: "3", dir: "auto", maxlength: String(CHECK_LIMITS.instructions), placeholder: "For example: if the bit is missing or anything is taped on, take the drill out of use and tell the technician." });
  const refSave = el("button", { type: "submit", class: "primary" }, "Save reference");
  const refProblem = el("p", { class: "small", role: "status" });
  const refForm = el(
    "form",
    { class: "ref-form", novalidate: "" },
    el("label", { for: "ref-tool" }, "Tool"),
    refTool,
    refCurrent,
    el("label", { for: "ref-photo" }, "Reference photo"),
    el("p", { class: "muted small" }, "Whole tool, plain background, good light."),
    refFile,
    el("label", { for: "ref-instructions" }, "Maintenance instructions"),
    refText,
    el("div", { class: "actions" }, refSave),
    refProblem,
  );

  const checkTool = el("select", { id: "check-tool" });
  const checkFile = el("input", { id: "check-photo", type: "file", accept: "image/*" });
  const checkSend = el("button", { type: "submit" }, "Send for checking");
  const checkProblem = el("p", { class: "small", role: "status" });
  const checkForm = el(
    "form",
    { class: "ref-form", novalidate: "" },
    el("label", { for: "check-tool" }, "Tool"),
    checkTool,
    el("label", { for: "check-photo" }, "Photo of the tool now"),
    checkFile,
    el("div", { class: "actions" }, checkSend),
    checkProblem,
  );

  function say(target: HTMLElement, text: string, isError: boolean): void {
    target.textContent = text;
    target.className = `small ${isError ? "error" : "muted"}`;
  }

  function fillToolSelect(select: HTMLSelectElement): void {
    const chosen = select.value;
    const list = tools();
    const key = list.map((t) => `${t.id}=${t.name}`).join("|");
    if (select.dataset.key === key) return;
    select.dataset.key = key;
    select.replaceChildren(...list.map((t) => el("option", { value: t.id }, t.name)));
    if (list.some((t) => t.id === chosen)) select.value = chosen;
  }

  let refShownFor = "";
  function renderReference(force = false): void {
    fillToolSelect(refTool);
    fillToolSelect(checkTool);
    const id = refTool.value;
    const ref = references.get(id);
    const key = `${id}|${ref?.updatedAt?.getTime() ?? ""}|${ref?.instructions ?? ""}`;
    if (!force && key === refShownFor) return;
    refShownFor = key;
    refPhotos.release();
    refCurrent.replaceChildren(
      ref?.photo
        ? el("figure", { class: "ref-figure" }, refPhotos.img(ref.photo, `Reference photo of ${toolName(id)}`, "ref-photo"), el("figcaption", { class: "muted small" }, `Set by ${ref.updatedByName} · ${formatWhen(ref.updatedAt)}`))
        : el("p", { class: "muted small" }, id ? "No reference photo yet." : "No tools yet."),
    );
    refText.value = ref?.instructions ?? "";
  }
  refTool.addEventListener("change", () => renderReference(true));

  refForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const file = refFile.files?.[0];
    // The tool and text as they are now: changing the tool while the photo shrinks must not save it
    // under the other tool (review 2026-12-12).
    const tool = refTool.value;
    const text = refText.value;
    const existing = references.get(tool)?.photo ?? null;
    const wrong = !tool ? "Choose a tool." : !file && !existing ? "Choose a photo." : instructionsProblem(text);
    if (wrong) return say(refProblem, wrong, true);
    refSave.disabled = true;
    refTool.disabled = true;
    say(refProblem, "Saving...", false);
    (file ? shrinkPhoto(file) : Promise.resolve(existing as Uint8Array))
      .then((bytes) => ctx.repo.setReference(ctx.me, tool, bytes, text))
      .then(() => {
        refFile.value = "";
        say(refProblem, "Saved.", false);
      })
      .catch((error: unknown) => say(refProblem, `Not saved. ${error instanceof Error && !("code" in error) ? error.message : friendlyError(error)}`, true))
      .finally(() => {
        refSave.disabled = false;
        refTool.disabled = false;
      });
  });

  checkForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const file = checkFile.files?.[0];
    const tool = checkTool.value;
    if (!tool) return say(checkProblem, "Choose a tool.", true);
    if (!file) return say(checkProblem, "Choose a photo.", true);
    checkSend.disabled = true;
    checkTool.disabled = true;
    say(checkProblem, "Sending...", false);
    shrinkPhoto(file)
      .then((bytes) => ctx.repo.submitCheck(ctx.me, tool, bytes))
      .then(() => {
        checkFile.value = "";
        filter = "all";
        renderList();
        say(checkProblem, "Sent.", false);
      })
      .catch((error: unknown) => say(checkProblem, `Not sent. ${error instanceof Error && !("code" in error) ? error.message : friendlyError(error)}`, true))
      .finally(() => {
        checkSend.disabled = false;
        checkTool.disabled = false;
      });
  });

  // ---------- desktop alerts ----------
  // Browsers ask the person once; after that the dashboard can raise a notification for a new
  // check that needs review while this tab is in the background. On: nothing to say. Blocked in the
  // browser: a small badge, since only the browser's own settings can undo it.
  const alertsSlot = el("div", { class: "alerts-slot" });
  function renderAlerts(): void {
    if (typeof Notification === "undefined" || Notification.permission === "granted") {
      alertsSlot.replaceChildren();
      return;
    }
    if (Notification.permission === "denied") {
      const off = badge("Alerts off", "gray");
      off.title = "Notifications are blocked for this site in your browser.";
      alertsSlot.replaceChildren(off);
      return;
    }
    const turnOn = el("button", { type: "button" }, "Turn on alerts");
    turnOn.addEventListener("click", () => void Notification.requestPermission().then(renderAlerts));
    alertsSlot.replaceChildren(turnOn);
  }
  renderAlerts();

  // ---------- data ----------

  cleanup.add(
    ctx.repo.watchChecks(
      (next) => {
        checks = next;
        checksError = null;
        renderList();
      },
      (error) => {
        checksError = error;
        renderList();
      },
    ),
  );
  cleanup.add(
    ctx.repo.watchReferences(
      (next) => {
        references = next;
        renderReference(true);
        renderList();
      },
      () => undefined,
    ),
  );
  cleanup.add(() => {
    for (const card of cards.values()) card.photos.release();
    for (const id of [...orderViews.keys()]) dropOrder(id);
    ordersList?.destroy();
    refPhotos.release();
  });

  renderList();
  renderReference(true);

  const element = el(
    "div",
    { class: "page-checks" },
    pageHeader("Checks", "Suggested by the assistant. You decide."),
    // Like Tools: the filter tabs on the left, the alerts state on the right of the same row.
    el("div", { class: "toolbar-row" }, filterBar, alertsSlot),
    list,
    el(
      "div",
      { class: "check-tools" },
      el("section", { class: "panel", "aria-labelledby": "ref-heading" }, el("h2", { id: "ref-heading" }, "Reference photo and instructions"), refForm),
      // A test tool: people send checks from the phone app, so production builds leave it out.
      import.meta.env.DEV ? el("section", { class: "panel", "aria-labelledby": "send-heading" }, el("h2", { id: "send-heading" }, "Send a check"), checkForm) : null,
    ),
  );

  return {
    element,
    update() {
      renderReference();
      renderList();
    },
    destroy: () => cleanup.run(),
  };
}
