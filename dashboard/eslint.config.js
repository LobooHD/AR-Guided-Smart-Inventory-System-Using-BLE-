import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      // All DOM text goes through textContent. innerHTML is how XSS gets in, so it is banned.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent or the el() helper instead." },
        { property: "outerHTML", message: "Use textContent or the el() helper instead." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: "Build elements with el()." },
      ],
    },
  },
);
