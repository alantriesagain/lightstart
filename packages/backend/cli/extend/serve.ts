/**
 * @file `light serve` extended by the backend: a project with
 * `src/backend.ts` (or `.js`) gets its self-hosted backend at `/db`, and
 * `@lightstart/auth`'s sign-in at `/api/auth`, over one SQLite file. Without
 * that config the route claims nothing, so installing the package is inert.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineExtension } from "@lightstart/cli";
import type {} from "@lightstart/dev";
import { App, pass } from "@lightstart/server";

import { projectBackend } from "../../server/project.ts";

const SECTIONS = ["dependencies", "devDependencies", "peerDependencies"];

/** Whether the project's `package.json` names `@lightstart/backend` in a dependency list. */
const projectHasBackend = (projectDir: string): boolean => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(projectDir, "package.json"), "utf8"));
  } catch {
    return false;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const pkg = parsed as Record<string, unknown>;
  for (const section of SECTIONS) {
    const deps = pkg[section];
    if (deps === null || typeof deps !== "object" || Array.isArray(deps)) continue;
    if (Object.prototype.hasOwnProperty.call(deps, "@lightstart/backend")) return true;
  }
  return false;
};

export default defineExtension("serve", {
  async setup(ctx, _args, api) {
    if (!projectHasBackend(ctx.projectDir)) return;
    try {
      const backend = await projectBackend(ctx.projectDir);
      if (backend === null) return;
      const serve = async (c: import("@lightstart/server").Context) => (await backend.app.handle(c)) ?? pass();
      const mount = new App().all("/db/*", serve).all("/db", serve).all("/api/auth/*", serve);
      api.handle(mount);
    } catch (error) {
      ctx.log.error(`The backend did not start: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
});
