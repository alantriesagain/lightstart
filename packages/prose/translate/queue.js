/**
 * What a locale still needs: for every canonical record, whether its
 * translation file is missing, a stub nobody translated, stale against the
 * record, or done. The unit of a batch, for a person or a model.
 */

import { localeVariant } from "../locale-file.js";

/** @import { QueueRow } from "../types.ts" */
/** @import { ContentRecord, WalkContext } from "../project.js" */

/** @type {(s: string) => string} */
const normal = (s) => s.replace(/\s+/g, " ").replace(/["“”'‘’]/g, "").trim().toLowerCase();

/**
 * The fields a translation carries for a model: its `$localized`, else what
 * `light.content.localized.<dir>` declares.
 * @param {WalkContext} ctx
 * @param {Record<string, { $localized?: string[] }>} [schemas]
 * @returns {(model: string) => string[]}
 */
export const localizedFieldsOf = (ctx, schemas = {}) => {
  const declared = /** @type {Record<string, string[]>} */ (ctx.config.content?.localized ?? {});
  return (model) => (schemas[model]?.$localized?.length ? schemas[model].$localized ?? [] : declared[model] ?? []);
};

/** @type {(record: ContentRecord) => string} */
export const sourceStamp = (record) => String(record.data.updatedAt || record.data.publishedAt || "");

/**
 * @param {ContentRecord[]} records every record the walk found, canonical and translations
 * @param {{ locale: string, defaultLocale?: string, model?: string | null, fieldsOf: (model: string) => string[] }} options
 * @returns {QueueRow[]}
 */
export const queue = (records, { locale, defaultLocale = "en", model = null, fieldsOf }) => {
  const translations = new Map(records.filter((r) => r.lang === locale).map((r) => [r.canonical, r]));
  /** @type {QueueRow[]} */
  const rows = [];
  for (const record of records) {
    if (record.lang !== defaultLocale) continue;
    if (model && record.model !== model) continue;
    const fields = fieldsOf(record.model);
    if (!fields.length) continue;
    const target = localeVariant(record.file, locale);
    const stamp = sourceStamp(record);
    const translation = translations.get(record.canonical);
    /** @type {QueueRow["status"]} */
    let status = "missing";
    if (translation) {
      const translated = fields.some((f) => {
        const source = record.data[f];
        const own = translation.data[f];
        if (own === undefined || own === null || own === "") return false;
        return normal(String(Array.isArray(own) ? own.join("\n") : own)) !== normal(String(Array.isArray(source) ? source.join("\n") : source ?? ""));
      });
      const theirStamp = String(translation.data.sourceUpdatedAt ?? "");
      if (!translated) status = "stub";
      else if (stamp && theirStamp && theirStamp < stamp) status = "stale";
      else status = "translated";
    }
    rows.push({ model: record.model, slug: record.slug, file: record.file, target, status, sourceUpdatedAt: stamp, fields });
  }
  const rank = { missing: 0, stub: 0, stale: 1, translated: 2 };
  return rows.sort((a, b) => rank[a.status] - rank[b.status] || a.model.localeCompare(b.model) || a.slug.localeCompare(b.slug));
};

/**
 * @param {QueueRow[]} rows
 * @returns {string[]}
 */
export const formatQueue = (rows) => {
  /** @type {Map<string, Record<QueueRow["status"], number>>} */
  const counts = new Map();
  for (const r of rows) {
    const c = counts.get(r.model) ?? { missing: 0, stub: 0, stale: 0, translated: 0 };
    c[r.status]++;
    counts.set(r.model, c);
  }
  const lines = [];
  for (const [model, c] of counts) lines.push(`${model.padEnd(14)} ${String(c.translated).padStart(3)} translated  ${String(c.stale).padStart(3)} stale  ${String(c.stub).padStart(3)} stub  ${String(c.missing).padStart(3)} missing`);
  const pending = rows.filter((r) => r.status !== "translated");
  if (pending.length) {
    lines.push("");
    for (const r of pending.slice(0, 40)) lines.push(`  ${r.status.padEnd(8)} ${r.model}/${r.slug}`);
    if (pending.length > 40) lines.push(`  … ${pending.length - 40} more`);
  }
  return lines;
};
