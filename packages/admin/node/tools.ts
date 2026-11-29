/**
 * @file A tool's own HTTP routes on the dev server: finding the server module a
 * package's `adminServer` or a project tool's `<name>.server.js` names, and
 * loading it with the context it needs. A tool that throws while loading is the
 * caller's to report; `toolServerErrorApp` answers its routes with the message.
 * Mounting and the shared guards live beside the dev file API in `./serve.ts`.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { App, fail } from "@lightstart/server";
import { dependencyNames, packageJsonOf } from "@lightstart/app/node/generate.ts";
import { readEnv } from "@lightstart/cli/env.ts";
import { resolveAdminPath } from "./serve.ts";

/** What a tool's server module receives: where the project is, who the tool is, its settings and how to reach the project. */
export interface AdminServerContext {
  /** The project's absolute folder. */
  projectDir: string;
  /** The tool's name, as its page routes and `/__admin/tools/<name>/` know it. */
  name: string;
  /** The tool's entry in `defineAdmin({ tools })`; `{}` when it has none. */
  config: Record<string, unknown>;
  /** A variable from `process.env`, then the project's `.env` file, read once. */
  env(key: string): string | undefined;
  /** Resolve a project-relative path inside the admin's allowed folders, after the folder and symlink checks. */
  resolve(path: string): string;
}

/** The function a tool's server module default-exports. */
export type AdminServerStart = (ctx: AdminServerContext) => App;

/** Keep a tool server module's typed context and keep its default export. */
export const defineAdminServer = (start: AdminServerStart): AdminServerStart => start;

/** One discovered server module: the tool it belongs to and its absolute path. */
export interface AdminToolServer {
  name: string;
  path: string;
}

/** One loaded tool server, ready to mount under its name. */
export interface LoadedToolServer {
  name: string;
  app: App;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return null;
  }
};

/** The tool name a package's own name gives it: `@example/tool` is `tool`. */
const toolNameOfPackage = (name: string): string => {
  const slash = name.lastIndexOf("/");
  return slash < 0 ? name : name.slice(slash + 1);
};


const packageToolServers = (project: string): AdminToolServer[] => {
  const require = createRequire(join(project, "package.json"));
  const found: AdminToolServer[] = [];
  for (const name of dependencyNames(project)) {
    const path = packageJsonOf(require, name);
    if (path === null) continue;
    const pkg = readJson(path);
    if (!isRecord(pkg) || !isRecord(pkg["light"])) continue;
    const light = pkg["light"];
    if (typeof light["admin"] !== "string") continue;
    const server = light["adminServer"];
    if (typeof server !== "string" || server === "") continue;
    found.push({ name: toolNameOfPackage(name), path: join(dirname(path), server.replace(/^\.\//, "")) });
  }
  return found;
};

const projectToolServers = (project: string): AdminToolServer[] => {
  const dir = join(project, "src", "admin");
  if (!existsSync(dir)) return [];
  const found: AdminToolServer[] = [];
  for (const file of readdirSync(dir)) {
    const match = /^(.+)\.server\.(ts|js)$/.exec(file);
    if (match === null) continue;
    found.push({ name: match[1] ?? file, path: join(dir, file) });
  }
  return found;
};

/** Every tool with a server, a package's `adminServer` first and a project's own `<name>.server` after, sorted by name; a later one with the same name wins. */
export const discoverToolServers = (project: string): AdminToolServer[] => {
  const byName = new Map<string, AdminToolServer>();
  for (const entry of packageToolServers(project)) byName.set(entry.name, entry);
  for (const entry of projectToolServers(project)) byName.set(entry.name, entry);
  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
};

/** The context a tool's server module receives: its settings, the project's `.env` read once, and paths kept inside the admin's folders. */
export const adminServerContext = (projectDir: string, folders: readonly string[], name: string, config: Record<string, unknown>): AdminServerContext => {
  const file = readEnv(projectDir);
  return {
    projectDir,
    name,
    config,
    env: (key: string): string | undefined => process.env[key] ?? file[key],
    resolve: (path: string): string => resolveAdminPath(projectDir, folders, path),
  };
};

/** What loading a tool server needs. */
export interface LoadToolServerOptions {
  projectDir: string;
  folders: readonly string[];
  name: string;
  /** The server module's absolute path. */
  path: string;
  /** The tool's entry in `defineAdmin({ tools })`; `{}` when it has none. */
  config: Record<string, unknown>;
}

/** Import a tool's server module and run its `defineAdminServer` function with the context; an import or factory error is thrown. */
export const loadToolServer = async (options: LoadToolServerOptions): Promise<App> => {
  const module = (await import(`${pathToFileURL(options.path).href}?mtime=${String(Date.now())}`)) as { default?: unknown };
  const start = module.default;
  if (typeof start !== "function") throw new Error(`${options.path} default-exports no defineAdminServer function`);
  const app: unknown = (start as AdminServerStart)(adminServerContext(options.projectDir, options.folders, options.name, options.config));
  if (!(app instanceof App)) throw new Error(`${options.path} did not answer a server App`);
  return app;
};

/** The app a tool whose server module threw answers with: every route under its prefix is the message as a 500. */
export const toolServerErrorApp = (error: unknown): App => {
  const message = error instanceof Error ? error.message : String(error);
  return new App().all("/", () => fail(message, 500)).all("/*", () => fail(message, 500));
};
