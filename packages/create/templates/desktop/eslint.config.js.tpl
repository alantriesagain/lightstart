/** __TITLE__ lints with light's recommended config, its TypeScript with light's TypeScript one. */

import recommended from "@lightstart/light/eslint/recommended.js";
import typescript from "@lightstart/light/eslint/typescript.js";

export default [{ ignores: ["node_modules/**", "dist/**", ".deployed/**", ".light/**", ".data/**"] }, recommended, typescript];
