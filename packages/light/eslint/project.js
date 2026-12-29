/**
 * @lightstart/light/eslint/project.js: what `light lint` runs a project with when it has no
 * `eslint.config.js`: the recommended config, and light's TypeScript one where
 * `typescript-eslint` is installed.
 */

import recommended from "./recommended.js";

const typescript = await import("./typescript.js").then(
  (module) => module.default,
  (/** @type {unknown} */ error) => {
    if (error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND") return null;
    throw error;
  },
);

/** @type {import("eslint").Linter.Config[]} */
export default typescript === null ? [recommended] : [recommended, typescript];
