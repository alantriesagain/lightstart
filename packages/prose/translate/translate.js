/**
 * One record, or one locale file, into another language through a model,
 * with the brief as the system message and the linter as the reviewer. The
 * caller hands in `complete`, so the same code runs against the bridge, any
 * OpenAI-compatible endpoint, or a fake in a test. Nothing here commits: a
 * file that still fails the lint after one retry is left on disk with its
 * findings, for a person to finish.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { lintRecordData } from "../project.js";
import { renderGuide } from "../styles/guide.js";
import { translationFile } from "./stubs.js";

/** @import { Finding, Rule, Voice, QueueRow } from "../types.ts" */
/** @import { ContentRecord } from "../project.js" */
/** @import { Reference } from "../styles/guide.js" */

/**
 * @typedef {(options: { system: string, prompt: string }) => Promise<string>} Completer
 */

const NAME_FIELDS = new Set(["name", "title"]);

/**
 * The reference records' texts, source beside translation, for the brief.
 * @param {ContentRecord[]} records
 * @param {Voice | undefined} voice
 * @param {string} locale
 * @param {string} defaultLocale
 * @returns {Reference[]}
 */
export const referencesFor = (records, voice, locale, defaultLocale) => {
  const out = [];
  for (const key of voice?.references ?? []) {
    const source = records.find((r) => r.canonical === key && r.lang === defaultLocale);
    if (!source) continue;
    const target = records.find((r) => r.canonical === key && r.lang === locale);
    out.push({ model: source.model, slug: source.slug, source: source.fields, target: target?.fields ?? null });
  }
  return out;
};

/**
 * The JSON object in a model's answer, fences and prose around it tolerated.
 * @param {string} text
 * @returns {Record<string, unknown> | null}
 */
export const parseAnswer = (text) => {
  const unfenced = text.replace(/^[\s\S]*?```(?:json)?\s*/i, "").replace(/```[\s\S]*$/, "");
  for (const candidate of [unfenced, text]) {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch { }
  }
  return null;
};

/** @type {(value: unknown) => value is string | string[]} */
const isText = (value) => typeof value === "string" || (Array.isArray(value) && value.every((v) => typeof v === "string"));

/**
 * The answer restricted to the record's translatable fields, the shape of
 * each kept (a list stays a list of the same length), every other key dropped.
 * @param {Record<string, unknown>} answer
 * @param {ContentRecord} record
 * @param {string[]} fields
 * @returns {Record<string, unknown>}
 */
export const takeFields = (answer, record, fields) => {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const field of fields) {
    const source = field === "body" ? record.fields.body : record.data[field];
    const value = answer[field];
    if (!isText(value)) continue;
    if (Array.isArray(source) !== Array.isArray(value)) continue;
    if (Array.isArray(source) && Array.isArray(value) && source.length !== value.length) continue;
    out[field] = value;
  }
  return out;
};

/** @type {(f: Finding) => string} */
const line = (f) => `${f.field ?? ""}: ${f.message}`;

/**
 * @param {{ record: ContentRecord, fields: string[], locale: string, defaultLocale?: string, brief: string, references: Reference[], rules: Rule[], complete: Completer, retries?: number }} options
 * @returns {Promise<{ values: Record<string, unknown>, findings: Finding[], attempts: number }>} `attempts` is the number of requests made.
 */
export const translateRecord = async ({ record, fields, locale, defaultLocale = "en", brief, references, rules, complete, retries = 1 }) => {
  const source = Object.fromEntries(fields.map((f) => [f, f === "body" ? record.fields.body ?? "" : record.data[f]]).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)));
  const contract = [
    `Answer with one JSON object and nothing else. Its keys are exactly: ${Object.keys(source).join(", ")}.`,
    "Each value is the field translated; a list stays a list of the same length and order.",
    `A proper name (${[...NAME_FIELDS].join(", ")} when it is the name of a place, a bar, a party or a person) is returned as it is; a descriptive one ("Sunset run") is translated.`,
    "Keep every place name, street name, neighbourhood, number, time and price exactly as written. Keep the markdown of the body.",
  ].join("\n");
  const system = `${brief}\n\n${contract}`;
  const own = references.filter((r) => r.model === record.model && r.target).slice(0, 3);
  const examples = own.length ? `\n\nHow a ${record.model} reads in both languages:\n${own.map((r) => `${defaultLocale}: ${JSON.stringify(r.source)}\n${locale}: ${JSON.stringify(r.target)}`).join("\n\n")}` : "";
  const base = `Translate this ${record.model} (${record.slug}) from ${defaultLocale} to ${locale}.${examples}\n\n${JSON.stringify(source, null, 2)}`;
  let prompt = base;
  /** @type {Record<string, unknown>} */
  let values = {};
  /** @type {Finding[]} */
  let findings = [];
  let attempts = 0;
  while (attempts <= retries) {
    attempts++;
    const answer = parseAnswer(await complete({ system, prompt }));
    if (!answer) {
      prompt = `${base}\n\nThe last answer was not a JSON object. Answer with the JSON object only.`;
      continue;
    }
    values = takeFields(answer, record, fields);
    const missing = Object.keys(source).filter((k) => !(k in values));
    /** @type {Record<string, unknown>} */
    const data = { ...record.data, ...values, locale };
    findings = lintRecordData({ model: record.model, data, fields: record.declared, lang: locale, rules, format: record.file.endsWith(".json") ? "json" : undefined }).filter((f) => f.level === "error");
    const untranslated = fields.filter((f) => values[f] !== undefined && !NAME_FIELDS.has(f) && JSON.stringify(values[f]) === JSON.stringify(source[f]));
    if (!missing.length && !findings.length && !untranslated.length) break;
    const notes = [
      ...missing.map((k) => `${k}: missing from the answer`),
      ...untranslated.map((k) => `${k}: came back in ${defaultLocale}; translate it`),
      ...findings.map(line),
    ];
    prompt = `${base}\n\nYour last answer was:\n${JSON.stringify(values, null, 2)}\n\nIt fails the house style:\n- ${notes.join("\n- ")}\n\nAnswer again, fixing only that.`;
  }
  return { values, findings, attempts };
};

/**
 * Translate the rows of a queue, a few at a time, writing each translation
 * file as it lands.
 * @param {{ projectDir: string, rows: QueueRow[], byFile: Map<string, ContentRecord>, records: ContentRecord[], locale: string, defaultLocale?: string, rules: Rule[], voice?: Voice, stats?: import("../stats.js").ModelStats[], appName?: string, complete: Completer, concurrency?: number, onDone?: (row: QueueRow, result: { findings: Finding[], attempts: number, written: boolean, error?: string }) => void }} options
 * @returns {Promise<Array<{ row: QueueRow, findings: Finding[], attempts: number, written: boolean, error?: string }>>}
 */
export const translateRows = async ({ projectDir, rows, byFile, records, locale, defaultLocale = "en", rules, voice, stats = [], appName, complete, concurrency = 2, onDone }) => {
  const references = referencesFor(records, voice, locale, defaultLocale);
  const brief = renderGuide({ rules, stats, voice, lang: locale, defaultLocale, references, appName });
  const pending = [...rows];
  /** @type {Array<{ row: QueueRow, findings: Finding[], attempts: number, written: boolean, error?: string }>} */
  const results = [];
  const worker = async () => {
    for (let row = pending.shift(); row; row = pending.shift()) {
      const record = byFile.get(row.file);
      if (!record) continue;
      /** @type {{ row: QueueRow, findings: Finding[], attempts: number, written: boolean, error?: string }} */
      let result;
      try {
        const { values, findings, attempts } = await translateRecord({ record, fields: row.fields, locale, defaultLocale, brief, references, rules, complete });
        const written = Object.keys(values).length > 0;
        if (written) await fs.writeFile(path.join(projectDir, row.target), translationFile(record, { locale, fields: row.fields, values, sourceUpdatedAt: row.sourceUpdatedAt }), "utf8");
        result = { row, findings, attempts, written };
      } catch (error) {
        result = { row, findings: [], attempts: 0, written: false, error: error instanceof Error ? error.message : String(error) };
      }
      results.push(result);
      onDone?.(row, result);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, rows.length)) }, worker));
  return results;
};

/**
 * @param {Record<string, unknown>} node
 * @param {string} [prefix]
 * @param {Map<string, unknown>} [out]
 * @returns {Map<string, unknown>}
 */
export const flattenLocale = (node, prefix = "", out = new Map()) => {
  for (const [key, value] of Object.entries(node)) {
    const at = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !("one" in value && "other" in value)) flattenLocale(/** @type {Record<string, unknown>} */ (value), at, out);
    else out.set(at, value);
  }
  return out;
};

/**
 * @param {Map<string, unknown>} flat
 * @returns {Record<string, unknown>}
 */
export const nestLocale = (flat) => {
  /** @type {Record<string, unknown>} */
  const root = {};
  for (const [key, value] of flat) {
    const parts = key.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) node = /** @type {Record<string, unknown>} */ (node[part] ??= {});
    node[parts[parts.length - 1]] = value;
  }
  return root;
};

/** @type {(s: string) => string[]} */
const placeholders = (s) => [...s.matchAll(/\{[\w.]+\}/g)].map((m) => m[0]).sort();

/** @type {(v: unknown) => string} */
const asKey = (v) => (typeof v === "string" ? "s" : "p");

/**
 * The keys `en` has that the locale lacks, translated in chunks, plurals and
 * placeholders held to the source's shape; the merged tree comes back for the
 * caller to serialize.
 * @param {{ source: Record<string, unknown>, target: Record<string, unknown>, locale: string, defaultLocale?: string, brief: string, complete: Completer, chunk?: number, retries?: number }} options
 * @returns {Promise<{ tree: Record<string, unknown>, translated: number, missing: string[], rejected: string[] }>}
 */
export const translateLocaleTree = async ({ source, target, locale, defaultLocale = "en", brief, complete, chunk = 60, retries = 1 }) => {
  const flatSource = flattenLocale(source);
  const flatTarget = flattenLocale(target);
  const todo = [...flatSource].filter(([k]) => !flatTarget.has(k) && k !== "locale");
  const contract = [
    `These are user-interface strings of an app: labels, buttons, short sentences. Translate each from ${defaultLocale} to ${locale}.`,
    "Answer with one JSON object and nothing else, the same keys, each value translated.",
    "A value that is an object with \"one\" and \"other\" is a plural: answer the same object with both forms.",
    "Keep every {placeholder} exactly as written. A label stays a label: a button is a verb, no trailing period where the source has none, the same capitalisation style.",
  ].join("\n");
  const system = `${brief}\n\n${contract}`;
  /** @type {string[]} */
  const rejected = [];
  let translated = 0;
  for (let i = 0; i < todo.length; i += chunk) {
    const slice = todo.slice(i, i + chunk);
    const want = Object.fromEntries(slice);
    let prompt = JSON.stringify(want, null, 2);
    /** @type {Set<string>} */
    const left = new Set(slice.map(([k]) => k));
    for (let attempt = 0; attempt <= retries && left.size; attempt++) {
      const answer = parseAnswer(await complete({ system, prompt }));
      if (!answer) continue;
      for (const key of [...left]) {
        const src = flatSource.get(key);
        const val = answer[key];
        if (val === undefined || asKey(val) !== asKey(src)) continue;
        if (typeof src === "string" && typeof val === "string") {
          if (placeholders(src).join() !== placeholders(val).join()) continue;
          flatTarget.set(key, val);
        } else if (src && typeof src === "object" && val && typeof val === "object") {
          const s = /** @type {Record<string, string>} */ (src);
          const v = /** @type {Record<string, unknown>} */ (val);
          if (typeof v.one !== "string" || typeof v.other !== "string" || placeholders(s.one).join() !== placeholders(v.one).join() || placeholders(s.other).join() !== placeholders(v.other).join()) continue;
          flatTarget.set(key, { one: v.one, other: v.other });
        } else continue;
        left.delete(key);
        translated++;
      }
      if (left.size) prompt = `${JSON.stringify(Object.fromEntries([...left].map((k) => [k, flatSource.get(k)])), null, 2)}\n\nThese were missing or lost a {placeholder} last time: ${[...left].join(", ")}. Answer them again.`;
    }
    rejected.push(...left);
  }
  if (flatSource.has("locale")) flatTarget.set("locale", locale);
  const ordered = new Map();
  for (const [k] of flatSource) if (flatTarget.has(k)) ordered.set(k, flatTarget.get(k));
  for (const [k, v] of flatTarget) if (!ordered.has(k)) ordered.set(k, v);
  return { tree: nestLocale(ordered), translated, missing: todo.map(([k]) => k), rejected };
};

/**
 * A locale module's source, the shape the project's files have.
 * @param {Record<string, unknown>} tree
 * @returns {string}
 */
export const serializeLocale = (tree) => {
  /** @type {(value: unknown, depth: number) => string} */
  const render = (value, depth) => {
    if (typeof value === "string") return JSON.stringify(value);
    if (!value || typeof value !== "object") return JSON.stringify(value);
    const pad = "  ".repeat(depth + 1);
    const entries = Object.entries(value);
    if ("one" in value && "other" in value) return `{ ${entries.map(([k, v]) => `${k}: ${render(v, depth + 1)}`).join(", ")} }`;
    return `{\n${entries.map(([k, v]) => `${pad}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${render(v, depth + 1)},`).join("\n")}\n${"  ".repeat(depth)}}`;
  };
  return `export default ${render(tree, 0)};\n`;
};
