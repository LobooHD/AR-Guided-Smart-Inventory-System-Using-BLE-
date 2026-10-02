import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      // All DOM text goes through text nodes. innerHTML is how XSS gets in, so it is banned.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent or the el() helper instead." },
        { property: "outerHTML", message: "Use textContent or the el() helper instead." },
        { object: "document", property: "write", message: "Build elements with el()." },
        { object: "document", property: "writeln", message: "Build elements with el()." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: "Build elements with el()." },
        { selector: "CallExpression[callee.property.name='createContextualFragment']", message: "Build elements with el()." },
      ],
      // Strings must never become code.
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
    },
  },
);
