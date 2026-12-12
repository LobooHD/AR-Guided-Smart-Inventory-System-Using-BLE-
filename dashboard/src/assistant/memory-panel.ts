// "Your assistant": how it talks to you (Personal), what it remembers about you (Memory), and the
// earlier conversations it keeps (Past chats), ADR 0011. Only you and the assistant can read any
// of it. One column of fields, short labels, and icon buttons to forget or delete.
import { errorState, loadingState } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { formatWhen, plural } from "../lib/format";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";
import {
  DEFAULT_PROFILE, LANGUAGE_LABELS, LENGTH_LABELS, MEMORY_LIMITS, STYLE_LABELS, byLearned, factProblem, newestEpisodes, profileProblem,
  type AssistantProfile, type MemoryEpisode, type MemoryFact,
} from "./assistant-model";
import type { AssistantRepo } from "./assistant-repo";

export interface MemoryPanel {
  element: HTMLElement;
  destroy(): void;
}

function select<T extends string>(id: string, labels: Record<T, string>): HTMLSelectElement {
  return el("select", { id }, ...Object.entries<string>(labels).map(([value, label]) => el("option", { value }, label)));
}

/** A 44 px icon button that deletes one item; if that fails it says so and can be pressed again. */
function removeButton(label: string, problem: HTMLElement, remove: () => Promise<void>): HTMLButtonElement {
  const button = el("button", { type: "button", class: "icon-button memory-remove", "aria-label": label, title: label.startsWith("Forget") ? "Forget" : "Delete" }, icon("trash", "icon icon-sm"));
  button.addEventListener("click", () => {
    button.disabled = true;
    problem.hidden = true;
    remove().catch(() => {
      button.disabled = false;
      problem.textContent = "Couldn't delete. Try again.";
      problem.hidden = false;
    });
  });
  return button;
}

export function createMemoryPanel(ctx: { me: UserProfile; repo: AssistantRepo; onProfile?: (profile: AssistantProfile) => void }): MemoryPanel {
  const cleanup = new Cleanup();
  const uid = ctx.me.uid;
  let profile: AssistantProfile = DEFAULT_PROFILE;
  let dirty = false;
  let facts: MemoryFact[] | null = null;
  let factsError: unknown = null;
  let episodes: MemoryEpisode[] | null = null;
  let episodesError: unknown = null;

  // ---- settings ----
  const callMe = el("input", { id: "ai-call-me", maxlength: String(MEMORY_LIMITS.callMe), autocomplete: "nickname", dir: "auto" });
  const name = el("input", { id: "ai-name", maxlength: String(MEMORY_LIMITS.assistantName), placeholder: DEFAULT_PROFILE.assistantName, dir: "auto" });
  const style = select("ai-style", STYLE_LABELS);
  const length = select("ai-length", LENGTH_LABELS);
  const language = select("ai-language", LANGUAGE_LABELS);
  const about = el("textarea", { id: "ai-about", rows: "3", maxlength: String(MEMORY_LIMITS.about), placeholder: "e.g. I check the drills on Sundays.", dir: "auto" });
  const memoryOn = el("input", { id: "ai-memory-on", type: "checkbox" });
  const save = el("button", { type: "submit", class: "primary" }, "Save");
  const saved = el("p", { class: "muted small", role: "status" });
  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup.add(() => clearTimeout(savedTimer));
  /** "Saved" goes away by itself; a problem stays until the next change. */
  const say = (text: string, brief = false) => {
    clearTimeout(savedTimer);
    saved.textContent = text;
    if (brief) savedTimer = setTimeout(() => (saved.textContent = ""), 2000);
  };
  const field = (id: string, label: string, control: HTMLElement) => el("div", { class: "memory-field" }, el("label", { for: id }, label), control);
  const settingsForm = el(
    "form",
    { class: "memory-form", novalidate: "" },
    field("ai-call-me", "Your name", callMe),
    field("ai-name", "Assistant name", name),
    field("ai-style", "Tone", style),
    field("ai-length", "Length", length),
    field("ai-language", "Language", language),
    field("ai-about", "About you", about),
    el("div", { class: "memory-actions" }, save, saved),
  );

  let loaded = false;
  save.disabled = true;
  function fillSettings(): void {
    callMe.value = profile.callMe;
    name.value = profile.assistantName;
    style.value = profile.style;
    length.value = profile.length;
    language.value = profile.language;
    about.value = profile.about;
    memoryOn.checked = profile.memoryOn;
  }
  function readSettings(): AssistantProfile {
    return {
      callMe: callMe.value, assistantName: name.value.trim() || DEFAULT_PROFILE.assistantName, style: style.value as AssistantProfile["style"],
      length: length.value as AssistantProfile["length"], language: language.value as AssistantProfile["language"], about: about.value, memoryOn: memoryOn.checked,
    };
  }
  settingsForm.addEventListener("input", () => {
    dirty = true;
    say("");
  });
  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const next = readSettings();
    const wrong = profileProblem(next);
    if (wrong) return say(wrong);
    save.disabled = true;
    ctx.repo
      .saveProfile(uid, next)
      .then(() => {
        dirty = false;
        say("Saved", true);
      })
      .catch((error: unknown) => {
        say(`Not saved. ${friendlyError(error)}`);
      })
      .finally(() => {
        save.disabled = !loaded;
      });
  });

  // ---- facts ----
  const factList = el("ul", { class: "memory-list", "aria-label": "What the assistant remembers about you" });
  const factInput = el("input", { id: "ai-new-fact", maxlength: String(MEMORY_LIMITS.fact), placeholder: "Something it should always remember", dir: "auto" });
  const factAdd = el("button", { type: "submit" }, "Add");
  const factProblemText = el("p", { class: "error small", role: "alert" });
  factProblemText.hidden = true;

  // The memory switch sits with the memory and takes effect at once, without the Personal fields.
  memoryOn.disabled = true;
  memoryOn.addEventListener("change", () => {
    const next = { ...profile, memoryOn: memoryOn.checked };
    memoryOn.disabled = true;
    factProblemText.hidden = true;
    ctx.repo
      .saveProfile(uid, next)
      .catch((error: unknown) => {
        memoryOn.checked = profile.memoryOn;
        factProblemText.textContent = `Not saved. ${friendlyError(error)}`;
        factProblemText.hidden = false;
      })
      .finally(() => {
        memoryOn.disabled = !loaded;
      });
  });
  const factForm = el("form", { class: "memory-add", novalidate: "" }, el("label", { for: "ai-new-fact", class: "visually-hidden" }, "Something to remember"), factInput, factAdd);
  factForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = factInput.value.trim();
    const wrong = factProblem(text);
    factProblemText.textContent = wrong ?? "";
    factProblemText.hidden = wrong === null;
    if (wrong) return;
    factAdd.disabled = true;
    ctx.repo
      .addFact(uid, text)
      .then(() => {
        factInput.value = "";
      })
      .catch((error: unknown) => {
        factProblemText.textContent = `Not added. ${friendlyError(error)}`;
        factProblemText.hidden = false;
      })
      .finally(() => {
        factAdd.disabled = false;
      });
  });

  function renderFacts(): void {
    if (factsError) return void factList.replaceChildren(el("li", {}, errorState("the memory", factsError)));
    if (facts === null) return void factList.replaceChildren(el("li", {}, loadingState("Loading...")));
    if (facts.length === 0) {
      return void factList.replaceChildren(el("li", { class: "muted small" }, profile.memoryOn ? "Nothing yet." : "Memory is off"));
    }
    factList.replaceChildren(
      ...byLearned(facts).map((f) => {
        const problem = el("p", { class: "error small", role: "alert" });
        problem.hidden = true;
        const forget = removeButton(`Forget: ${f.text}`, problem, () => ctx.repo.deleteFact(uid, f.id));
        const meta = `${f.source === "you" ? "Added by you" : "From a chat"}${f.createdAt ? ` · ${formatWhen(f.createdAt)}` : ""}`;
        return el("li", { class: "memory-item" }, el("div", {}, el("p", { class: "pre-wrap", dir: "auto" }, f.text), el("p", { class: "muted small" }, meta), problem), forget);
      }),
    );
  }

  // ---- earlier conversations ----
  const episodeList = el("ul", { class: "memory-list", "aria-label": "Earlier conversations it remembers" });
  function renderEpisodes(): void {
    if (episodesError) return void episodeList.replaceChildren(el("li", {}, errorState("earlier conversations", episodesError)));
    if (episodes === null) return void episodeList.replaceChildren(el("li", {}, loadingState("Loading...")));
    if (episodes.length === 0) return void episodeList.replaceChildren(el("li", { class: "muted small", title: "A chat is summarised here after a 30-minute pause." }, "No past chats yet."));
    episodeList.replaceChildren(
      ...newestEpisodes(episodes).map((e) => {
        const problem = el("p", { class: "error small", role: "alert" });
        problem.hidden = true;
        const remove = removeButton("Delete this summary", problem, () => ctx.repo.deleteEpisode(uid, e.id));
        return el("li", { class: "memory-item" }, el("div", {}, el("p", { class: "pre-wrap", dir: "auto" }, e.summary), el("p", { class: "muted small" }, e.messages > 0 ? `${formatWhen(e.to)} · ${plural(e.messages, "message")}` : formatWhen(e.to)), problem), remove);
      }),
    );
  }

  cleanup.add(
    ctx.repo.watchProfile(
      uid,
      ctx.me.displayName,
      (next) => {
        profile = next;
        // Save only once the real settings arrived: saving the defaults over them would switch
        // memory back on without the person knowing (review 2026-12-12).
        loaded = true;
        save.disabled = false;
        memoryOn.disabled = false;
        memoryOn.checked = profile.memoryOn;
        if (!dirty) fillSettings();
        // The chat uses the assistant's name and the name to greet the person by.
        ctx.onProfile?.(profile);
        renderFacts();
      },
      (error) => {
        fillSettings();
        if (!loaded) say(`Your settings couldn't be loaded, so they can't be saved right now. ${friendlyError(error)}`);
      },
    ),
  );
  cleanup.add(ctx.repo.watchFacts(uid, (next) => { facts = next; factsError = null; renderFacts(); }, (error) => { factsError = error; renderFacts(); }));
  cleanup.add(ctx.repo.watchEpisodes(uid, (next) => { episodes = next; episodesError = null; renderEpisodes(); }, (error) => { episodesError = error; renderEpisodes(); }));
  fillSettings();
  renderFacts();
  renderEpisodes();

  const element = el(
    "section",
    { class: "panel memory-panel", "aria-label": "Your assistant" },
    el("h2", {}, "Your assistant"),
    el("p", { class: "muted small memory-privacy" }, "Private to you. Admins can't see it."),
    el("section", { class: "memory-section", "aria-labelledby": "ai-personal" }, el("h3", { id: "ai-personal" }, "Personal"), settingsForm),
    el(
      "section",
      { class: "memory-section", "aria-labelledby": "ai-memory" },
      el("h3", { id: "ai-memory" }, "Memory"),
      el("label", { class: "checkbox", for: "ai-memory-on" }, memoryOn, " Remember what I tell it"),
      factList,
      factForm,
      factProblemText,
    ),
    el("section", { class: "memory-section", "aria-labelledby": "ai-past" }, el("h3", { id: "ai-past" }, "Past chats"), episodeList),
  );
  return { element, destroy: () => cleanup.run() };
}
