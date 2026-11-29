/**
 * Which fields of a record are prose, and so are linted: a model's `$prose`
 * when declared, else its `$localized` minus `name` and `title` plus `body`,
 * else what `light.prose.fields.<dir>` or `light.content.localized.<dir>`
 * says for a content directory with no model.
 */

/** @import { ProseConfig } from "./types.ts" */

const NAMES = new Set(["name", "title"]);

/**
 * @param {string} model
 * @param {{ schema?: Record<string, { $prose?: string[], $localized?: string[] } | undefined>, config?: ProseConfig, localized?: Record<string, string[]> }} source
 * @returns {string[]}
 */
export const proseFieldsOf = (model, { schema = {}, config = {}, localized = {} } = {}) => {
  const def = schema[model];
  if (def?.$prose?.length) return [...def.$prose];
  if (def?.$localized?.length) return [...new Set([...def.$localized.filter((f) => !NAMES.has(f)), "body"])];
  if (config.fields?.[model]?.length) return [...config.fields[model]];
  if (localized[model]?.length) return localized[model].filter((f) => !NAMES.has(f));
  return [];
};
