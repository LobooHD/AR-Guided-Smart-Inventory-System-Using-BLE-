import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";

export interface LoginOptions {
  /** Why the last session ended (switched off, wrong role, idle), shown above the form. */
  notice: string | null;
  signIn(email: string, password: string, keepSignedIn: boolean): Promise<void>;
}

export function mountLogin(root: HTMLElement, options: LoginOptions): () => void {
  const email = el("input", { type: "email", id: "email", autocomplete: "username", required: "", maxlength: "254", spellcheck: "false" });
  const password = el("input", { type: "password", id: "password", autocomplete: "current-password", required: "", maxlength: "128" });
  const reveal = el("button", { type: "button", class: "quiet", "aria-controls": "password", "aria-pressed": "false" }, "Show");
  const keep = el("input", { type: "checkbox", id: "keep-signed-in" });
  const message = el("p", { class: "error", role: "alert" }, options.notice ?? "");
  const submit = el("button", { type: "submit", class: "primary" }, "Sign in");

  reveal.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    reveal.textContent = show ? "Hide" : "Show";
    reveal.setAttribute("aria-pressed", String(show));
    password.focus();
  });

  const form = el(
    "form",
    { class: "card login stack", novalidate: "" },
    el("h1", {}, "Login"),
    el("p", { class: "muted" }, "Admins and technicians only. Employees use the phone app."),
    el("label", { for: "email" }, "Email"),
    email,
    el("label", { for: "password" }, "Password"),
    el("div", { class: "with-button" }, password, reveal),
    el(
      "label",
      { class: "checkbox", for: "keep-signed-in" },
      keep,
      " Keep me signed in on this computer",
      el("span", { class: "muted block small" }, "Leave this off on shared computers: you'll be signed out when the browser closes or after 30 idle minutes."),
    ),
    message,
    submit,
  );

  let busy = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    if (email.value.trim() === "" || password.value === "") {
      message.textContent = "Enter your email and password.";
      (email.value.trim() === "" ? email : password).focus();
      return;
    }
    busy = true;
    message.textContent = "";
    submit.disabled = true;
    submit.textContent = "Signing in...";
    try {
      await options.signIn(email.value, password.value, keep.checked);
      // The session listener in main.ts swaps the view once the profile has been checked.
    } catch (e) {
      message.textContent = friendlyError(e);
      password.focus();
    } finally {
      busy = false;
      password.value = "";
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  });

  root.replaceChildren(form);
  email.focus();
  return () => {
    // Don't leave a typed password in a detached form.
    password.value = "";
  };
}
