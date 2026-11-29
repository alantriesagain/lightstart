/**
 * The string values of a `locales/<locale>.js` module as segments: the module
 * is imported and its keys flattened the way the locale tests do, then each
 * value is found in the source after its key so a finding has a line and a
 * column. A value the source does not spell as one literal (a computed one)
 * is linted at the key's line.
 */

import { pathToFileURL } from "node:url";

/** @import { Segment } from "../types.ts" */

/**
 * @param {Record<string, unknown>} node
 * @param {string} [prefix]
 * @param {Array<[string, string]>} [out]
 * @returns {Array<[string, string]>}
 */
export const flattenLocale = (node, prefix = "", out = []) => {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.push([path, value]);
    else if (value && typeof value === "object") flattenLocale(/** @type {Record<string, unknown>} */ (value), path, out);
  }
  return out;
};

/** @type {(s: string) => string} */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * @param {{ file: string, code: string, tree: Record<string, unknown>, lang: string }} options
 * @returns {Segment[]}
 */
export const localeSegments = ({ file, code, tree, lang }) => {
  /** @type {Segment[]} */
  const out = [];
  let cursor = 0;
  for (const [path, value] of flattenLocale(tree)) {
    if (!value.trim()) continue;
    const key = path.split(".").pop() ?? path;
    const keyRe = new RegExp(`(?:^|[\\s{,])(?:${escape(key)}|"${escape(key)}"|'${escape(key)}'):\\s*`, "g");
    keyRe.lastIndex = cursor;
    const at = keyRe.exec(code);
    const from = at ? at.index + at[0].length : cursor;
    const literal = code.indexOf(value, from);
    const start = literal !== -1 && literal - from < 8 ? literal : from;
    if (literal !== -1 && literal - from < 8) cursor = literal + value.length;
    else if (at) cursor = from;
    out.push({ file, model: "locale", slug: path, field: "copy", lang, kind: "literal", text: value, start });
  }
  return out;
};

/**
 * @param {string} absolutePath
 * @returns {Promise<Record<string, unknown>>}
 */
export const importLocale = async (absolutePath) => {
  const mod = await import(`${pathToFileURL(absolutePath).href}?t=${Date.now()}`);
  return /** @type {Record<string, unknown>} */ (mod.default ?? mod);
};
