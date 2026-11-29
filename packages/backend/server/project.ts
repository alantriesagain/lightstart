/**
 * @file A project's backend, opened once per project folder and shared by
 * every route of the dev server: the `/db` mount and a project's own routes
 * read through the same instance, so there is one writer. A project has a
 * backend when it has `src/backend.ts` or `src/backend.js`; its file is
 * `.data/backend.db` unless the config names another `dbPath`.
 */

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createNodeBackend } from "./node.ts";

import type { Backend, CreateOptions } from "../index.ts";

interface BackendConfig extends CreateOptions {
  dbPath?: string | null;
  seed?: (backend: Backend) => unknown;
}

const opened = new Map<string, Promise<Backend | null>>();

const configFile = (projectDir: string): string | null => {
  const ts = join(projectDir, "src", "backend.ts");
  const js = join(projectDir, "src", "backend.js");
  if (existsSync(ts) && existsSync(js)) throw new Error("The app has both src/backend.ts and src/backend.js; keep one of them");
  if (existsSync(ts)) return ts;
  return existsSync(js) ? js : null;
};

const open = async (projectDir: string, seed: boolean): Promise<Backend | null> => {
  const file = configFile(projectDir);
  if (file === null) return null;
  const module: unknown = await import(`${pathToFileURL(file).href}?mtime=${String(Date.now())}`);
  const loaded = module as { default?: BackendConfig } & BackendConfig;
  const config: BackendConfig = loaded.default ?? loaded;
  const backend = await createNodeBackend({
    ...config,
    dbPath: process.env["LIGHT_BACKEND_SQLITE_PATH"] ?? config.dbPath ?? join(projectDir, ".data", "backend.db"),
    env: { ...process.env, ...(config.env ?? {}) },
  });
  if (seed && typeof config.seed === "function") await config.seed(backend);
  return backend;
};

/**
 * The project's backend, or null when the project has no `src/backend`;
 * opened on the first call. `seed: false` opens it without running the
 * project's seed, as a worker does once the primary seeded.
 */
export const projectBackend = (projectDir: string, options: { seed?: boolean } = {}): Promise<Backend | null> => {
  const key = resolve(projectDir);
  let opening = opened.get(key);
  if (opening === undefined) {
    opening = open(key, options.seed ?? true);
    opened.set(key, opening);
    opening.catch(() => opened.delete(key));
  }
  return opening;
};

export default { projectBackend };
