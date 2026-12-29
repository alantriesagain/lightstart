/**
 * @lightstart/light/eslint/typescript.js: light's house style over TypeScript, one flat config
 * object for a project's `.ts` files beside `recommended.js`. The rules are the recommended ones,
 * with the two that misread types (`no-unused-vars` and the JSDoc `any` check) replaced by
 * TypeScript's own, and JSDoc welcome on the members of what a module exports. It needs `typescript-eslint` and `typescript` installed beside it.
 */

import ts from "typescript-eslint";
import recommended from "./recommended.js";

/** @type {import("eslint").Linter.Config} */
const config = {
  ...recommended,
  files: ["**/*.ts", "**/*.mts", "**/*.cts"],
  ignores: ["**/*.d.ts"],
  languageOptions: { ...recommended.languageOptions, parser: /** @type {import("eslint").Linter.Parser} */ (ts.parser) },
  plugins: { ...recommended.plugins, "@typescript-eslint": /** @type {import("eslint").ESLint.Plugin} */ (ts.plugin) },
  rules: {
    ...recommended.rules,
    "no-unused-vars": "off",
    "@typescript-eslint/no-unused-vars": recommended.rules?.["no-unused-vars"] ?? "warn",
    "light/no-non-jsdoc-comments": ["error", { members: true }],
    "light/no-explicit-any-jsdoc": "off",
    "@typescript-eslint/no-explicit-any": "warn",
  },
};

export default config;
