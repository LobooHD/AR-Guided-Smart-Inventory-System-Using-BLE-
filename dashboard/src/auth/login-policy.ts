// What the sign-in form checks before it asks Firebase, so a typo gets an answer next to the
// field at once instead of a round trip and a vague refusal. Pure, so it is unit tested.

export interface SignInProblems {
  email: string | null;
  password: string | null;
}

const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @param email as typed; spaces around it are forgiven */
export function checkSignIn(email: string, password: string): SignInProblems {
  const address = email.trim();
  return {
    email:
      address === ""
        ? "Enter your email."
        : LOOKS_LIKE_EMAIL.test(address)
          ? null
          : "That email address doesn't look right. It should look like name@company.com.",
    // Not trimmed: a password may really start or end with a space.
    password: password === "" ? "Enter your password." : null,
  };
}
