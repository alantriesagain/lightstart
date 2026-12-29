/**
 * @file @lightstart/light/test/serve.js
 * A static server for a package folder with a runner page: the package and
 * the packages it declares resolve through an importmap built from their
 * `exports`, and `node:test`, `node:assert` and `node:assert/strict` resolve
 * to the shims beside this module. It runs on `@lightstart/server` (an optional
 * peer `light test` and `light serve` need): the runner page's route, and every
 * other path through the static plugin's guard and lookup, TypeScript stripped
 * as it goes out.
 */

import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { App, html, text } from "@lightstart/server";
import { serve as listen } from "@lightstart/server/node";
import { Static } from "@lightstart/server/static";
import { asPackageJson } from "../check/walk.js";
import { runnerPage } from "./page.js";

/**
 * A TypeScript module as the JavaScript a browser runs: node blanks the
 * annotations in place, so every line and column stays where it was and
 * stack traces need no source map. Node flags the call as experimental with
 * a warning, which says nothing to a test run.
 * @param {string} file
 */
const stripped = (file) => {
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  try {
    return stripTypeScriptTypes(readFileSync(file, "utf8"));
  } finally {
    process.emitWarning = warn;
  }
};

const isBare = (/** @type {string} */ specifier) => !/^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/|\.)/.test(specifier);

const resolveSpecifier = (/** @type {string} */ specifier, /** @type {Record<string, string>} */ importmap) => {
  if (Object.prototype.hasOwnProperty.call(importmap, specifier)) return importmap[specifier];
  for (let slash = specifier.lastIndexOf("/"); slash > 0; slash = specifier.lastIndexOf("/", slash - 1)) {
    const key = specifier.slice(0, slash + 1);
    if (Object.prototype.hasOwnProperty.call(importmap, key)) return importmap[key] + specifier.slice(slash + 1);
  }
  return null;
};

const IMPORT_SPECIFIER = /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\2/g;

const rewriteSpecifiers = (/** @type {string} */ source, /** @type {Record<string, string>} */ importmap) => {
  if (Object.keys(importmap).length === 0) return source;
  return source.replace(IMPORT_SPECIFIER, (/** @type {string} */ match, /** @type {string} */ prefix, /** @type {string} */ quote, /** @type {string} */ specifier) => {
    if (!isBare(specifier)) return match;
    const target = resolveSpecifier(specifier, importmap);
    return target === null ? match : prefix + quote + target + quote;
  });
};

/** @param {string} dir */
const manifestOf = (dir) => {
  const file = path.join(dir, "package.json");
  return existsSync(file) ? asPackageJson(JSON.parse(readFileSync(file, "utf8"))) : null;
};

const BROWSER_CONDITIONS = ["import", "browser", "default"];
const OTHER_CONDITIONS = [...BROWSER_CONDITIONS, "node", "require"];

/**
 * @param {unknown} target
 * @param {readonly string[]} conditions
 * @returns {string | null}
 */
const matchOf = (target, conditions) => {
  if (typeof target === "string") return target;
  if (typeof target !== "object" || target === null) return null;
  const options = Array.isArray(target) ? target : Object.entries(target).flatMap(([condition, value]) => (conditions.includes(condition) ? [value] : []));
  for (const option of options) {
    const entry = matchOf(option, conditions);
    if (entry !== null) return entry;
  }
  return null;
};

/**
 * The file a package's `exports` target names for a page, its conditions in the order the package
 * wrote them: the same reading as `light serve`'s importmap.
 * @param {unknown} target
 */
const entryOf = (target) => matchOf(target, BROWSER_CONDITIONS) ?? matchOf(target, OTHER_CONDITIONS);

/**
 * Whether a manifest makes a package part of an app's browser code, so its own
 * dependencies are mapped too: the same rule as `light serve`'s importmap.
 * @param {Record<string, unknown> | null} pkg
 */
const isLightPackage = (pkg) => {
  const light = pkg?.["light"];
  if (typeof light !== "object" || light === null || Array.isArray(light)) return false;
  const fields = /** @type {Record<string, unknown>} */ (light);
  return typeof fields["extension"] === "string" || typeof fields["admin"] === "string" || typeof fields["tags"] === "string" || fields["locales"] === true;
};

/**
 * The importmap a page in `root` needs: the root package by its own name,
 * every package it declares, the dependencies of those that are light
 * packages (followed through light packages, each under its parent's URL, the
 * first entry for a specifier kept), and the `node:` shims.
 * @param {string} root
 * @returns {{ imports: Record<string, string>, lightDir: string }}
 */
export const importmapFor = (root) => {
  /** @type {Record<string, string>} */
  const imports = {};
  const urlOf = (/** @type {string} */ dir, /** @type {string} */ file) => `/${path.relative(root, path.join(dir, file)).split(path.sep).join("/")}`;
  const map = (/** @type {string} */ dir, keep = false) => {
    const pkg = manifestOf(dir);
    if (!pkg?.name) return null;
    const set = (/** @type {string} */ key, /** @type {string} */ value) => {
      if (!keep || !Object.prototype.hasOwnProperty.call(imports, key)) imports[key] = value;
    };
    const folderOf = (/** @type {string} */ folder) => urlOf(dir, folder).replace(/\/?$/, "/");
    const declared = /** @type {unknown} */ (pkg.exports);
    const bySubpath = typeof declared === "object" && declared !== null && Object.keys(declared).some((key) => key.startsWith("."));
    for (const [key, target] of Object.entries(bySubpath ? /** @type {object} */ (declared) : { ".": declared ?? pkg.main ?? "./index.js" })) {
      const entry = entryOf(target);
      if (entry === null) continue;
      if (key === ".") set(pkg.name, urlOf(dir, entry));
      else if (key === "./*") set(`${pkg.name}/`, dir === root ? "/" : folderOf(entry.endsWith("/*") ? entry.slice(0, -1) : ""));
      else if (key.startsWith("./") && key.endsWith("/*") && entry.endsWith("/*")) set(`${pkg.name}/${key.slice(2, -1)}`, folderOf(entry.slice(0, -1)));
      else if (key.startsWith("./") && !key.includes("*")) set(`${pkg.name}/${key.slice(2)}`, urlOf(dir, entry));
    }
    return pkg;
  };
  const self = manifestOf(root);
  map(root);
  /** @type {string[]} */
  const followed = [];
  for (const section of ["dependencies", "devDependencies", "peerDependencies"])
    for (const name of Object.keys(self?.[section] ?? {})) {
      const dir = path.join(root, "node_modules", name);
      if (isLightPackage(map(dir))) followed.push(dir);
    }
  const seen = new Set(followed);
  while (followed.length > 0) {
    const parent = /** @type {string} */ (followed.shift());
    const pkg = manifestOf(parent);
    for (const section of ["dependencies", "peerDependencies"])
      for (const name of Object.keys(pkg?.[section] ?? {})) {
        const own = path.join(parent, "node_modules", name);
        const dir = existsSync(path.join(own, "package.json")) ? own : path.join(root, "node_modules", name);
        if (seen.has(dir) || !existsSync(path.join(dir, "package.json"))) continue;
        seen.add(dir);
        if (isLightPackage(map(dir, true))) followed.push(dir);
      }
  }
  const lightDir = self?.name === "@lightstart/light" ? root : path.join(root, "node_modules", "@lightstart", "light");
  imports["node:test"] = urlOf(lightDir, "test/node-test.js");
  imports["node:assert"] = urlOf(lightDir, "test/node-assert.js");
  imports["node:assert/strict"] = urlOf(lightDir, "test/node-assert-strict.js");
  return { imports, lightDir };
};

export const RUNNER_PATH = "/__light/runner";

/**
 * Serve `root` on `port` (0 picks a free one). `RUNNER_PATH?file=<url>` is the
 * runner page for one test file; a folder answers its `index.html`. `render`
 * replaces the runner page light serves. With a `base` (`/budget`), a path
 * under it answers the same file as the path without it, for an app that
 * reaches its own files through its deploy base.
 * @param {string} root
 * @param {number} [port]
 * @param {(options: import("../cli/extensions.ts").RunnerPageOptions) => string} [render]
 * @param {string} [base]
 * @returns {Promise<{ server: import("node:http").Server, url: string }>}
 */
export const serve = async (root, port = 0, render = runnerPage, base = "") => {
  const prefix = base.replace(/^\/+|\/+$/g, "");
  const { imports, lightDir } = importmapFor(root);
  const harnessUrl = `/${path.relative(root, path.join(lightDir, "test/harness.js")).split(path.sep).join("/")}`;
  const reportUrl = `/${path.relative(root, path.join(lightDir, "test/report.js")).split(path.sep).join("/")}`;
  const files = new Static({ root, dotfiles: true, cacheControl: "no-store" });
  const publicFiles = new Static({ root: path.join(root, "public"), dotfiles: true, cacheControl: "no-store" });
  const app = new App()
    .get(RUNNER_PATH, (c) => html(render({ file: c.query("file") ?? "", importmap: imports, harnessUrl, reportUrl })).header("cache-control", "no-store"))
    .get("/*", async (c) => {
      const given = c.param("*") ?? "";
      const rest = prefix !== "" && given.startsWith(`${prefix}/`) ? given.slice(prefix.length + 1) : given;
      const found = await files.find(rest);
      if (found === null) {
        const fromPublic = await publicFiles.find(rest);
        return fromPublic === null ? text("", 404) : publicFiles.reply(c, fromPublic);
      }
      if (found.path.endsWith(".ts") && !found.path.endsWith(".d.ts")) return text(rewriteSpecifiers(stripped(found.path), imports)).header("content-type", "text/javascript; charset=utf-8").header("cache-control", "no-store");
      if (/\.(?:js|mjs)$/.test(found.path)) return text(rewriteSpecifiers(readFileSync(found.path, "utf8"), imports)).header("content-type", "text/javascript; charset=utf-8").header("cache-control", "no-store");
      return files.reply(c, found);
    });
  const node = await listen(app, { port, host: "127.0.0.1" });
  return { server: node.server, url: `http://127.0.0.1:${node.port}` };
};

/**
 * `light serve [dir] [--port <n>]`: serve a folder the way the test runner
 * does, TypeScript stripped as it goes out, for light's examples and any page
 * that loads light's sources directly. A folder answers its `index.html`.
 * Runs until interrupted.
 * @param {string[]} args
 * @returns {Promise<number>}
 */
export const serveCommand = async (args) => {
  const at = args.indexOf("--port");
  const port = at >= 0 ? Number(args[at + 1]) : 8000;
  const dir = path.resolve(args.find((arg, i) => !arg.startsWith("--") && (at < 0 || i !== at + 1)) ?? ".");
  const { url } = await serve(dir, port);
  console.log(`serving ${dir} at ${url}`);
  return new Promise(() => {});
};
