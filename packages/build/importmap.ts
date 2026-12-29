/**
 * @file A page's importmap: parse it and resolve a bare specifier through its exact keys and its
 * trailing-slash prefix keys, the longest prefix first, to a path relative to the page, or
 * to the app's root for a target that starts with a slash.
 */
import { join, resolve } from "node:path";

/** The importmap of a page: its `imports` map of specifier keys to targets. */
export type ImportMap = { imports: Record<string, string> };

const hasScheme = (value: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(value);

const isRemote = (target: string): boolean => target.startsWith("//") || hasScheme(target);

const joinTarget = (target: string, rest: string): string => {
  if (rest === "") return target;
  return target.endsWith("/") ? target + rest : target + "/" + rest;
};

const targetPath = (target: string, pageDir: string, root: string): string | null => {
  if (isRemote(target)) return null;
  return target.startsWith("/") ? join(root, target) : resolve(pageDir, target);
};

/** Parse the JSON text of an importmap script into its `imports` map. */
export const parseImportMap = (text: string): ImportMap => {
  const value = JSON.parse(text) as { imports?: Record<string, string> };
  return { imports: value.imports ?? {} };
};

/** Resolve a bare specifier through an importmap to an absolute path, or null when it names none. A target from the site's root (`/src/x.js`) is a file under `root`, the page's folder when left out. */
export const resolveSpecifier = (importMap: ImportMap, specifier: string, pageDir: string, root: string = pageDir): string | null => {
  const imports = importMap.imports;
  if (Object.hasOwn(imports, specifier)) return targetPath(imports[specifier]!, pageDir, root);
  let best = "";
  for (const key of Object.keys(imports)) {
    if (!key.endsWith("/") || !specifier.startsWith(key)) continue;
    if (key.length > best.length) best = key;
  }
  if (best === "") return null;
  return targetPath(joinTarget(imports[best]!, specifier.slice(best.length)), pageDir, root);
};
