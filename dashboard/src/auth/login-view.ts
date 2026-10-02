import { el } from "../lib/dom";
import { AccessDenied, signIn } from "./session";

export function renderLogin(root: HTMLElement): void {
  const email = el("input", { type: "email", id: "email", autocomplete: "username", required: "", maxlength: "120" });
  const password = el("input", { type: "password", id: "password", autocomplete: "current-password", required: "", maxlength: "128" });
  const error = el("p", { class: "error", role: "alert" });
  const submit = el("button", { type: "submit", class: "primary" }, "Sign in");

  const form = el(
    "form",
    { class: "card login stack" },
    el("h1", {}, "GP Inventory"),
    el("p", { class: "muted" }, "Admins and technicians only."),
    el("label", { for: "email" }, "Email"),
    email,
    el("label", { for: "password" }, "Password"),
    password,
    error,
    submit,
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    try {
      await signIn(email.value, password.value);
      // watchSession in main.ts swaps the view once sign-in lands.
    } catch (e) {
      // Same message for wrong email and wrong password, so the form can't be used to find accounts.
      error.textContent = e instanceof AccessDenied ? e.message : "That email and password don't match.";
    } finally {
      password.value = "";
      submit.disabled = false;
    }
  });

  root.replaceChildren(form);
  email.focus();
}
