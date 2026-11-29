/**
 * A translation file that is not a translation yet: the record's translatable
 * fields as they are, stamped with the record's date, for a person or a model
 * to replace. Written for every missing or stale row of the queue.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { serializeJsonRecord, serializeToMarkdown } from "../parse/model.js";

/** @import { QueueRow } from "../types.ts" */
/** @import { ContentRecord } from "../project.js" */

/** @type {(value: unknown) => boolean} */
const isEmpty = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * A translation file for a record, in the record's format: front matter and
 * body beside a markdown record, the object beside a JSON one.
 * @param {ContentRecord} record
 * @param {{ locale: string, fields: string[], values?: Record<string, unknown>, sourceUpdatedAt: string }} options
 * @returns {string}
 */
export const translationFile = (record, { locale, fields, values = record.data, sourceUpdatedAt }) => {
  /** @type {Record<string, unknown>} */
  const out = { locale, sourceUpdatedAt };
  for (const field of fields) {
    if (field === "body") continue;
    const value = values[field] ?? record.data[field];
    if (!isEmpty(value)) out[field] = value;
  }
  if (fields.includes("body")) {
    const body = values.body ?? record.fields.body ?? "";
    if (!isEmpty(body)) out.body = body;
  }
  return record.file.endsWith(".json") ? serializeJsonRecord(out) : serializeToMarkdown(out, "body");
};

/**
 * @param {string} projectDir
 * @param {QueueRow[]} rows
 * @param {Map<string, ContentRecord>} byFile canonical records by file
 * @param {{ locale: string, dry?: boolean }} options
 * @returns {Promise<QueueRow[]>} the rows written
 */
export const writeStubs = async (projectDir, rows, byFile, { locale, dry = false }) => {
  /** @type {QueueRow[]} */
  const written = [];
  for (const row of rows) {
    if (row.status !== "missing" && row.status !== "stale") continue;
    const record = byFile.get(row.file);
    if (!record) continue;
    if (!dry) await fs.writeFile(path.join(projectDir, row.target), translationFile(record, { locale, fields: row.fields, sourceUpdatedAt: row.sourceUpdatedAt }), "utf8");
    written.push(row);
  }
  return written;
};
