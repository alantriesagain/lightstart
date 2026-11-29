/**
 * @file The admin's own app: its sources in this package's `app/`, generated
 * into the project's `.light/admin/` with `generate(..., { app })` and its
 * extensions read from dependencies' `light.admin`. The server hooks and the
 * tests all ask for it here, so the folder, the name and the extension key
 * stay in one place.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "@lightstart/app/node/generate.ts";
import type { Generated } from "@lightstart/app/node/generate.ts";

/** The admin app's sources: this package's `app/` folder. */
export const adminAppSource = (): string => fileURLToPath(new URL("../app", import.meta.url));

/** What the admin app generation takes: `dev` includes a `devOnly` tool (a release build passes false). */
export interface GenerateAdminOptions {
  dev?: boolean;
}

/** The admin app's sources as the project linked them, so the generated imports stay under the project; this package's own `app/` when the project has no link. */
export const adminAppSourceIn = (project: string): string => {
  const linked = join(project, "node_modules", "@lightstart", "admin", "app");
  return existsSync(join(linked, "app.ts")) ? linked : adminAppSource();
};

/** Generate the admin app into the project's `.light/admin/`; null when its sources are missing. */
export const generateAdmin = async (project: string, options: GenerateAdminOptions = {}): Promise<Generated | null> => {
  const extensionDirs = join(project, "src", "admin");
  return await generate(project, {
    app: { name: "admin", src: adminAppSourceIn(project), extensionKey: "admin", ...(existsSync(extensionDirs) ? { extensionDirs: [extensionDirs] } : {}) },
    ...(options.dev === undefined ? {} : { dev: options.dev }),
  });
};
