// "Your assistant": how it talks to you, what it remembers about you, and the earlier
// conversations it keeps (ADR 0011). Only you and the assistant can read any of it.
import { errorState, loadingState } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { formatWhen } from "../lib/format";
import type { UserProfile } from "../lib/types";
import {
  DEFAULT_PROFILE, LANGUAGE_LABELS, LENGTH_LABELS, MEMORY_LIMITS, STYLE_LABELS, byLearned, factProblem, newestEpisodes, profileProblem,
  type AssistantProfile, type MemoryEpisode, type MemoryFact,
} from "./assistant-model";
import type { AssistantRepo } from "./assistant-repo";

export interface MemoryPanel {
  element: HTMLElement;
  /** The name the assistant goes by, for the chat. */
  assistantName(): string;
  destroy(): void;
}

function select<T extends string>(id: string, labels: Record<T, string>): HTMLSelectElement {
  return el("select", { id }, ...Object.entries<string>(labels).map(([value, label]) => el("option", { value }, label)));
}

export function createMemoryPanel(ctx: { me: UserProfile; repo: AssistantRepo; onName?: (name: string) => void }): MemoryPanel {
  const cleanup = new Cleanup();
  const uid = ctx.me.uid;
  let profile: AssistantProfile = DEFAULT_PROFILE;
  let dirty = false;
  let facts: MemoryFact[] | null = null;
  let factsError: unknown = null;
  let episodes: MemoryEpisode[] | null = null;
  let episodesError: unknown = null;

  // ---- settings ----
  const callMe = el("input", { id: "ai-call-me", maxlength: String(MEMORY_LIMITS.callMe), autocomplete: "nickname" });
  const name = el("input", { id: "ai-name", maxlength: String(MEMORY_LIMITS.assistantName), placeholder: DEFAULT_PROFILE.assistantName });
  const style = select("ai-style", STYLE_LABELS);
  const length = select("ai-length", LENGTH_LABELS);
  const language = select("ai-language", LANGUAGE_LABELS);
  const about = el("textarea", { id: "ai-about", rows: "3", maxlength: String(MEMORY_LIMITS.about), placeholder: "For example: I'm the workshop technician. I check the drills every Sunday." });
  const memoryOn = el("input", { id: "ai-memory-on", type: "checkbox" });
  const save = el("button", { type: "submit", class: "primary" }, "Save");
  const saved = el("p", { class: "muted small", role: "status" });
  const settingsForm = el(
    "form",
    { class: "memory-form", novalidate: "" },
    el("label", { for: "ai-call-me" }, "What should it call you?"), callMe,
    el("label", { for: "ai-name" }, "The assistant's name"), name,
    el("div", { class: "memory-row" },
      el("div", {}, el("label", { for: "ai-style" }, "Style"), style),
      el("div", {}, el("label", { for: "ai-length" }, "Answers"), length),
      el("div", {}, el("label", { for: "ai-language" }, "Language"), language),
    ),
    el("label", { for: "ai-about" }, "What should it know about you?"), about,
    el("label", { class: "checkbox", for: "ai-memory-on" }, memoryOn, " Let it remember new things from our conversations"),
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
    saved.textContent = "";
  });
  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const next = readSettings();
    const wrong = profileProblem(next);
    if (wrong) {
      saved.textContent = wrong;
      return;
    }
    save.disabled = true;
    ctx.repo
      .saveProfile(uid, next)
      .then(() => {
        dirty = false;
        saved.textContent = "Saved. It uses these from your next message.";
      })
      .catch((error: unknown) => {
        saved.textContent = `Not saved. ${friendlyError(error)}`;
      })
      .finally(() => {
        save.disabled = !loaded;
      });
  });

  // ---- facts ----
  const factList = el("ul", { class: "memory-list", "aria-label": "What the assistant remembers about you" });
  const factInput = el("input", { id: "ai-new-fact", maxlength: String(MEMORY_LIMITS.fact), placeholder: "Something it should always remember" });
  const factAdd = el("button", { type: "submit" }, "Add");
  const factProblemText = el("p", { class: "error small", role: "alert" });
  factProblemText.hidden = true;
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
      return void factList.replaceChildren(el("li", { class: "muted small" }, profile.memoryOn ? "Nothing yet. Tell it about yourself in the chat, or add something here." : "Nothing yet, and memory is off."));
    }
    factList.replaceChildren(
      ...byLearned(facts).map((f) => {
        const forget = el("button", { type: "button", class: "link-button small", "aria-label": `Forget: ${f.text}` }, "Forget");
        forget.addEventListener("click", () => {
          forget.disabled = true;
          ctx.repo.deleteFact(uid, f.id).catch(() => {
            forget.disabled = false;
          });
        });
        return el("li", { class: "memory-item" }, el("div", {}, el("p", { class: "pre-wrap", dir: "auto" }, f.text), el("p", { class: "muted small" }, f.source === "you" ? "Added by you" : "Learned in a conversation", f.createdAt ? ` · ${formatWhen(f.createdAt)}` : "")), forget);
      }),
    );
  }

  // ---- earlier conversations ----
  const episodeList = el("ul", { class: "memory-list", "aria-label": "Earlier conversations it remembers" });
  function renderEpisodes(): void {
    if (episodesError) return void episodeList.replaceChildren(el("li", {}, errorState("earlier conversations", episodesError)));
    if (episodes === null) return void episodeList.replaceChildren(el("li", {}, loadingState("Loading...")));
    if (episodes.length === 0) return void episodeList.replaceChildren(el("li", { class: "muted small" }, "A conversation is summarised here after a 30-minute pause."));
    episodeList.replaceChildren(
      ...newestEpisodes(episodes).map((e) => {
        const remove = el("button", { type: "button", class: "link-button small", "aria-label": "Delete this summary" }, "Delete");
        remove.addEventListener("click", () => {
          remove.disabled = true;
          ctx.repo.deleteEpisode(uid, e.id).catch(() => {
            remove.disabled = false;
          });
        });
        return el("li", { class: "memory-item" }, el("div", {}, el("p", { class: "pre-wrap", dir: "auto" }, e.summary), el("p", { class: "muted small" }, `${formatWhen(e.to)} · ${e.messages} messages`)), remove);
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
        if (!dirty) fillSettings();
        ctx.onName?.(profile.assistantName);
        renderFacts();
      },
      (error) => {
        fillSettings();
        if (!loaded) saved.textContent = `Your settings couldn't be loaded, so they can't be saved right now. ${friendlyError(error)}`;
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
    settingsForm,
    el("h3", {}, "What it remembers about you"),
    factList,
    factForm,
    factProblemText,
    el("h3", {}, "Earlier conversations"),
    episodeList,
    el("p", { class: "muted small" }, "Only you and the assistant can read this. Admins can't."),
  );
  return { element, assistantName: () => profile.assistantName, destroy: () => cleanup.run() };
}
