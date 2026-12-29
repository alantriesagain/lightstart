/**
 * @file The importmap a dev page needs: a package's own entries and those of the packages it
 * declares, merged with the map an `index.html` already carries (the page's entries win).
 */
import { join, relative, sep } from "node:path";

/** A bare specifier and the URL path it resolves to. */
export type ImportMap = Record<string, string>;

/** The parts of a `package.json` the importmap reads. */
export type PackageManifest = {
  name?: unknown;
  exports?: unknown;
  main?: unknown;
  dependencies?: unknown;
  devDependencies?: unknown;
  peerDependencies?: unknown;
  light?: unknown;
};

/** Where an importmap reports a specifier two packages want at different targets. */
export type ImportMapLog = { warn(message: string): void };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const BROWSER_CONDITIONS = ["import", "browser", "default"];
const OTHER_CONDITIONS = [...BROWSER_CONDITIONS, "node", "require"];

const matchOf = (target: unknown, conditions: readonly string[]): string | null => {
  if (typeof target === "string") return target;
  if (Array.isArray(target)) {
    const options: readonly unknown[] = target;
    for (const option of options) {
      const entry = matchOf(option, conditions);
      if (entry !== null) return entry;
    }
    return null;
  }
  if (!isRecord(target)) return null;
  for (const [condition, value] of Object.entries(target)) {
    if (!conditions.includes(condition)) continue;
    const entry = matchOf(value, conditions);
    if (entry !== null) return entry;
  }
  return null;
};

const entryOf = (target: unknown): string | null => matchOf(target, BROWSER_CONDITIONS) ?? matchOf(target, OTHER_CONDITIONS);

const exportsOf = (pkg: PackageManifest): Array<[string, string]> => {
  const value = pkg.exports;
  if (typeof value === "string") return [["." , value]];
  if (isRecord(value)) {
    const subpaths = Object.keys(value).some((key) => key.startsWith("."));
    const out: Array<[string, string]> = [];
    for (const [key, target] of Object.entries(subpaths ? value : { ".": value })) {
      const entry = entryOf(target);
      if (entry !== null) out.push([key, entry]);
    }
    return out;
  }
  return [["." , typeof pkg.main === "string" ? pkg.main : "./index.js"]];
};

const urlOf = (root: string, dir: string, file: string): string => {
  const rel = relative(root, join(dir, file)).split(sep).join("/");
  return "/" + rel;
};

const folderUrlOf = (root: string, dir: string, folder: string): string => {
  const url = urlOf(root, dir, folder);
  return url.endsWith("/") ? url : url + "/";
};

/**
 * The entries one package contributes, its `exports` read against `dir`. A pattern whose target
 * ends in its star (`"./addons/*": "./jsm/*"`) is a trailing-slash entry; one with more after the
 * star has no form in an importmap and is left out.
 */
export const packageImports = (root: string, dir: string, pkg: PackageManifest): Array<[string, string]> => {
  if (typeof pkg.name !== "string" || pkg.name === "") return [];
  const name = pkg.name;
  const out: Array<[string, string]> = [];
  for (const [key, entry] of exportsOf(pkg)) {
    if (key === ".") out.push([name, urlOf(root, dir, entry)]);
    else if (key === "./*") out.push([name + "/", dir === root ? "/" : folderUrlOf(root, dir, entry.endsWith("/*") ? entry.slice(0, -1) : "")]);
    else if (key.startsWith("./") && key.endsWith("/*") && entry.endsWith("/*")) out.push([name + "/" + key.slice(2, -1), folderUrlOf(root, dir, entry.slice(0, -1))]);
    else if (key.startsWith("./") && !key.includes("*")) out.push([name + "/" + key.slice(2), urlOf(root, dir, entry)]);
  }
  return out;
};

/**
 * The importmap of the packages whose manifests are given: the root first, then its dependencies.
 * The first package to name a specifier wins; a later one with a different target is reported.
 */
export const importMapFor = (root: string, packages: ReadonlyArray<{ dir: string; pkg: PackageManifest; from?: string }>, log?: ImportMapLog): ImportMap => {
  const map: ImportMap = {};
  const owners = new Map<string, string>();
  for (const entry of packages) {
    const name = typeof entry.pkg.name === "string" && entry.pkg.name !== "" ? entry.pkg.name : "a package";
    const owner = entry.from ?? name;
    for (const [specifier, target] of packageImports(root, entry.dir, entry.pkg)) {
      const kept = map[specifier];
      if (kept !== undefined) {
        if (kept !== target) log?.warn(`Importmap conflict for "${specifier}": "${owners.get(specifier) ?? owner}" wants ${kept} and "${owner}" wants ${target}; keeping ${kept}`);
        continue;
      }
      map[specifier] = target;
      owners.set(specifier, owner);
    }
  }
  return map;
};

/** Whether a manifest declares one of the fields that make a package part of an app's browser code. */
export const isLightPackage = (pkg: PackageManifest): boolean => {
  if (!isRecord(pkg.light)) return false;
  const light = pkg.light;
  return typeof light["extension"] === "string" || typeof light["admin"] === "string" || typeof light["tags"] === "string" || light["locales"] === true;
};

/** The declared package names of a manifest, in dependency, devDependency, peerDependency order. */
export const declaredPackages = (pkg: PackageManifest | null): string[] => {
  if (pkg === null) return [];
  const out: string[] = [];
  for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
    if (!isRecord(section)) continue;
    for (const name of Object.keys(section)) if (!out.includes(name)) out.push(name);
  }
  return out;
};

/** `base` with `page`'s entries on top. */
export const mergeImportMaps = (base: ImportMap, page: ImportMap): ImportMap => ({ ...base, ...page });

const IMPORTMAP_SCRIPT = /<script\b[^>]*\btype\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/i;

/** The `imports` of the importmap an HTML page already carries, empty when it has none or it is not JSON. */
export const importmapFromHtml = (html: string): ImportMap => {
  const found = IMPORTMAP_SCRIPT.exec(html);
  if (found === null || found[1] === undefined) return {};
  try {
    const data: unknown = JSON.parse(found[1]);
    if (!isRecord(data) || !isRecord(data["imports"])) return {};
    const pairs: Array<[string, string]> = [];
    for (const [specifier, target] of Object.entries(data["imports"])) if (typeof target === "string") pairs.push([specifier, target]);
    return Object.fromEntries(pairs);
  } catch {
    return {};
  }
};
