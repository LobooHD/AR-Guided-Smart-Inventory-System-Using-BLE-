// The sign-in form. Each field says what is wrong right under it, the password is only wiped when
// it was the thing that was wrong, and a dropped connection never costs the person their typing.
import { brandMark } from "../app/ui";
import { el } from "../lib/dom";
import { friendlyError, isWrongSignIn } from "../lib/errors";
import { checkSignIn } from "./login-policy";

export interface LoginOptions {
  /** Why the last session ended (switched off, wrong role, idle), shown above the form. */
  notice: string | null;
  /** "info" for an ending that was expected (left idle), so it doesn't look like a failure. */
  noticeTone?: "info" | "problem";
  signIn(email: string, password: string, keepSignedIn: boolean): Promise<void>;
}

interface Field {
  input: HTMLInputElement;
  error: HTMLParagraphElement;
}

function setFieldError(field: Field, text: string | null): void {
  field.error.textContent = text ?? "";
  if (text) field.input.setAttribute("aria-invalid", "true");
  else field.input.removeAttribute("aria-invalid");
}

export function mountLogin(root: HTMLElement, options: LoginOptions): () => void {
  const email: Field = {
    input: el("input", { type: "email", id: "email", autocomplete: "username", inputmode: "email", autocapitalize: "none", maxlength: "254", spellcheck: "false", "aria-describedby": "email-error" }),
    error: el("p", { class: "field-error", id: "email-error" }),
  };
  const password: Field = {
    input: el("input", { type: "password", id: "password", autocomplete: "current-password", maxlength: "128", "aria-describedby": "password-error" }),
    error: el("p", { class: "field-error", id: "password-error" }),
  };
  const reveal = el("button", { type: "button", class: "quiet", "aria-controls": "password", "aria-label": "Show password" }, "Show");
  const keep = el("input", { type: "checkbox", id: "keep-signed-in", "aria-describedby": "keep-help" });
  const message = el("p", { class: "error", role: "alert" });
  const submitLabel = el("span", {}, "Sign in");
  const spinner = el("span", { class: "spinner", "aria-hidden": "true", hidden: "" });
  const submit = el("button", { type: "submit", class: "primary large" }, spinner, submitLabel);

  reveal.addEventListener("click", () => {
    const show = password.input.type === "password";
    password.input.type = show ? "text" : "password";
    reveal.textContent = show ? "Hide" : "Show";
    reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
    password.input.focus();
  });
  for (const field of [email, password]) field.input.addEventListener("input", () => setFieldError(field, null));

  const calm = options.noticeTone === "info";
  const notice = options.notice ? el("p", { class: `callout ${calm ? "info" : "problem"}`, role: calm ? "status" : "alert" }, options.notice) : null;

  const form = el(
    "form",
    { class: "card login", novalidate: "", "aria-labelledby": "login-title" },
    el("div", { class: "login-brand" }, brandMark()),
    el("h1", { id: "login-title" }, "Sign in to Shelfinder"),
    el("p", { class: "muted" }, "For admins and technicians. Workers use the Shelfinder app on their phone."),
    notice,
    el("div", { class: "field" }, el("label", { for: "email" }, "Email"), email.input, email.error),
    el("div", { class: "field" }, el("label", { for: "password" }, "Password"), el("div", { class: "with-button" }, password.input, reveal), password.error),
    el("label", { class: "checkbox", for: "keep-signed-in" }, keep, el("span", {}, "Keep me signed in on this computer", el("span", { class: "muted block", id: "keep-help" }, "Don't tick this on a shared computer."))),
    message,
    submit,
    el("p", { class: "muted login-help" }, "Forgot your password? Ask an admin to reset it for you."),
  );

  let busy = false;
  const setBusy = (next: boolean) => {
    busy = next;
    submit.disabled = next;
    spinner.hidden = !next;
    submitLabel.textContent = next ? "Signing in" : "Sign in";
    form.setAttribute("aria-busy", String(next));
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    // The tidied address goes back into the box, so what is sent is what the person sees.
    email.input.value = email.input.value.trim();
    const problems = checkSignIn(email.input.value, password.input.value);
    setFieldError(email, problems.email);
    setFieldError(password, problems.password);
    message.textContent = "";
    if (problems.email || problems.password) {
      (problems.email ? email : password).input.focus();
      return;
    }
    if (!navigator.onLine) {
      message.textContent = "No internet connection. Check your Wi-Fi, then press Sign in again.";
      return;
    }
    setBusy(true);
    try {
      await options.signIn(email.input.value, password.input.value, keep.checked);
      // The session listener in main.ts swaps the view once the profile has been checked.
    } catch (e) {
      message.textContent = friendlyError(e);
      setBusy(false);
      if (isWrongSignIn(e)) {
        // Only now is the password worth typing again. After a lost connection or a lockout it
        // stays, so pressing Sign in once more is all it takes.
        password.input.value = "";
        password.input.focus();
      } else {
        submit.focus();
      }
      return;
    }
    setBusy(false);
  });

  root.replaceChildren(form);
  email.input.focus();

  return () => {
    // Don't leave a typed password in a detached form.
    password.input.value = "";
  };
}
