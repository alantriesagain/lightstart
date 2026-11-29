/**
 * The walk: every content record and translation file of a project (markdown
 * or JSON) as text segments that remember where they came from, the lint of
 * each segment in its record's language, and the corpus rules over the whole
 * set; plus the markdown documents `light.prose.docs` names, linted on their
 * own.
 */

import { corpusFindings } from "./corpus.js";
import { lint } from "./engine.js";
import { importLocale, localeSegments } from "./extract/locale.js";
import { plainText, withoutCode } from "./extract/markdown.js";
import { proseFieldsOf } from "./fields.js";
import { isRecordFile, isTranslation, localeOfFile, recordExt, stripLocale } from "./locale-file.js";
import { parseJsonSpans, parseMarkdownSpans } from "./parse/model.js";

/** @import { FieldSpan, Finding, ProseConfig, Rule, Segment } from "./types.ts" */

/**
 * @typedef {{
 *   model: string, slug: string, lang: string, file: string, canonical: string,
 *   data: Record<string, unknown>, declared: string[], fields: Record<string, string>, segments: Segment[],
 * }} ContentRecord
 */

/**
 * @typedef {{
 *   projectDir?: string,
 *   read(rel: string): string | null,
 *   code(rel: string): string | null,
 *   files(): string[],
 *   assetFiles(dir: string): string[],
 *   unlistedLocalFolders?(): string[],
 *   config: { i18n?: { defaultLocale?: string, locales?: string[] }, content?: { localized?: Record<string, string[]> }, [key: string]: unknown },
 * }} WalkContext
 */

/**
 * @typedef {{ $prose?: string[], $localized?: string[] }} ModelDef
 * @typedef {Record<string, ModelDef>} SchemaMap
 */

/**
 * The segments of one field from the parser's spans. A JSON span carries its
 * decoded text and the raw offset of each of its characters.
 * @param {string} raw
 * @param {FieldSpan[]} spans
 * @param {Omit<Segment, "text" | "start" | "kind" | "map" | "index">} base
 * @returns {Segment[]}
 */
const segmentsOf = (raw, spans, base) => {
  if (!spans.length) return [];
  if (spans[0].kind === "block") {
    let text = "";
    /** @type {number[]} */
    const map = [];
    spans.forEach((span, i) => {
      if (i) {
        text += "\n";
        map.push(spans[i - 1].end);
      }
      text += raw.slice(span.start, span.end);
      for (let o = span.start; o < span.end; o++) map.push(o);
    });
    return [{ ...base, kind: "block", text, start: spans[0].start, map }];
  }
  return spans.map((span) => ({
    ...base,
    kind: /** @type {Segment["kind"]} */ (span.kind),
    text: span.text ?? raw.slice(span.start, span.end),
    start: span.start,
    ...(span.map ? { map: span.map } : {}),
    index: span.index,
  }));
};

/** @type {(name: string) => "json" | "markdown" | null} the format of a file under `content/<model>/`, or null for one that is not a record or a translation */
const contentFormat = (name) => {
  const format = name.endsWith(".json") ? "json" : name.endsWith(".md") ? "markdown" : null;
  return format && isRecordFile(stripLocale(name), format) ? format : null;
};

/**
 * A record file's values, the place of each in the file, and its markdown
 * body: the text after the front matter, or a JSON record's `body` field.
 * @param {string} raw
 * @param {"json" | "markdown"} format
 * @returns {{ data: Record<string, unknown>, spans: Record<string, FieldSpan[]>, body: { text: string, base: number, map?: number[] } | null }}
 */
const parseContent = (raw, format) => {
  if (format === "json") {
    const { data, spans } = parseJsonSpans(raw);
    const span = spans.body?.[0];
    return { data, spans, body: span ? { text: span.text ?? "", base: span.start, map: [...(span.map ?? [])] } : null };
  }
  const { data, spans, bodyStart } = parseMarkdownSpans(raw);
  return { data, spans, body: { text: raw.slice(bodyStart), base: bodyStart } };
};

/**
 * Every record under `content/`, canonical files and translation files
 * alike, with the prose fields the schema and the config name.
 * @param {WalkContext} ctx
 * @param {{ config?: ProseConfig, schemas?: SchemaMap }} [options]
 * @returns {ContentRecord[]}
 */
export const collectRecords = (ctx, { config = {}, schemas = {} } = {}) => {
  const localized = /** @type {Record<string, string[]>} */ (ctx.config.content?.localized ?? {});
  const defaultLocale = /** @type {string} */ (ctx.config.i18n?.defaultLocale ?? "en");
  /** @type {ContentRecord[]} */
  const records = [];
  for (const file of ctx.assetFiles("content")) {
    const parts = file.split("/");
    const format = parts.length === 3 ? contentFormat(parts[2]) : null;
    if (!format) continue;
    const model = parts[1];
    const fields = proseFieldsOf(model, { schema: schemas, config, localized });
    if (!fields.length) continue;
    const raw = ctx.read(file);
    if (raw === null) continue;
    let parsed;
    try {
      parsed = parseContent(raw, format);
    } catch {
      continue;
    }
    const { data, spans, body } = parsed;
    const lang = localeOfFile(file) ?? defaultLocale;
    const canonical = stripLocale(parts[2]).slice(0, -recordExt(format).length);
    const slug = typeof data.slug === "string" && data.slug ? data.slug : canonical;
    /** @type {Segment[]} */
    const segments = [];
    /** @type {Record<string, string>} */
    const texts = {};
    for (const field of fields) {
      const base = { file, model, slug, field, lang };
      const own = field === "body"
        ? (() => {
            if (!body?.text.trim()) return [];
            const { text, map } = plainText(body.text, body.map ? 0 : body.base);
            const raws = body.map;
            return [/** @type {Segment} */ ({ ...base, kind: "body", text, start: body.base, map: raws ? [...map.map((o) => raws[o]), raws[raws.length - 1]] : map })];
          })()
        : segmentsOf(raw, spans[field] ?? [], base);
      if (!own.length) continue;
      segments.push(...own);
      texts[field] = own.map((s) => s.text).join("\n");
    }
    records.push({ model, slug, lang, file, canonical: `${model}/${canonical}`, data, declared: fields, fields: texts, segments });
  }
  return records;
};

/**
 * A segment offset back in the file.
 * @param {Segment} segment
 * @param {number} i
 */
export const rawOffset = (segment, i) => {
  if (!segment.map) return segment.start + i;
  if (i < segment.map.length) return segment.map[i];
  return (segment.map[segment.map.length - 1] ?? segment.start) + 1;
};

/**
 * The UI copy of every `src/locales/<locale>.js` as segments, each a label or
 * a sentence keyed by its dotted path. Skipped in a fixture with no project
 * dir.
 * @param {WalkContext} ctx
 * @returns {Promise<Segment[]>}
 */
export const collectLocaleSegments = async (ctx) => {
  if (!ctx.projectDir) return [];
  /** @type {Segment[]} */
  const out = [];
  for (const file of ctx.files().filter((f) => /^(?:src\/)?locales\/[^/]+\.(?:js|ts)$/.test(f) && !f.endsWith(".test.js") && !f.endsWith(".test.ts"))) {
    const code = ctx.code(file);
    if (code === null) continue;
    const lang = (file.split("/").pop() ?? "").replace(/\.(?:js|ts)$/, "");
    try {
      const tree = await importLocale(`${ctx.projectDir}/${file}`);
      out.push(...localeSegments({ file, code, tree, lang }));
    } catch {
      continue;
    }
  }
  return out;
};

const GLOB = /[*?[]/;

/** @type {(glob: string) => RegExp} */
const globPattern = (glob) => {
  const part = (/** @type {string} */ text) => text.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  return new RegExp(`^${glob.split("**/").map((chunk) => chunk.split("**").map(part).join(".*")).join("(?:.*/)?")}$`);
};

/**
 * The files one `docs` entry names: a path as written, or a glob with a
 * directory before its first wildcard (`design/**\/README.md`), matched
 * against that directory's files.
 * @param {WalkContext} ctx
 * @param {string} entry
 * @returns {string[]}
 */
const docFiles = (ctx, entry) => {
  const rel = entry.replace(/^\.\//, "");
  const hidden = (ctx.unlistedLocalFolders?.() ?? []).map((folder) => `${folder}/`);
  const visible = (/** @type {string} */ file) => !hidden.some((prefix) => file.startsWith(prefix));
  const wild = rel.search(GLOB);
  if (wild < 0) return ctx.read(rel) === null || !visible(rel) ? [] : [rel];
  const dir = rel.slice(0, rel.lastIndexOf("/", wild) + 1);
  if (!dir) return [];
  const pattern = globPattern(rel);
  return ctx.assetFiles(dir).filter((file) => pattern.test(file) && visible(file));
};

/**
 * The markdown documents `config.docs` names (a README, a design note), each
 * one segment of the words a reader sees: code blocks, code spans, link
 * targets and markup dropped. `missing` lists the entries that matched no
 * file, which the runner reports without failing.
 * @param {WalkContext} ctx
 * @param {{ config?: ProseConfig }} [options]
 * @returns {{ segments: Segment[], missing: string[] }}
 */
export const collectDocSegments = (ctx, { config = {} } = {}) => {
  const lang = /** @type {string} */ (ctx.config.i18n?.defaultLocale ?? "en");
  /** @type {Segment[]} */
  const segments = [];
  /** @type {string[]} */
  const missing = [];
  const seen = new Set();
  for (const entry of config.docs ?? []) {
    const files = docFiles(ctx, entry);
    if (!files.length) missing.push(entry);
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      const raw = ctx.read(file);
      if (raw === null || !raw.trim()) continue;
      const { text, map } = plainText(withoutCode(raw));
      segments.push({ file, model: "doc", slug: file, field: "body", lang, kind: "body", text, start: 0, map });
    }
  }
  return { segments, missing };
};

/**
 * Lint a project's content. `only` restricts the text rules to some files;
 * the corpus rules always see every record. `locales` are the UI copy
 * segments `collectLocaleSegments` gathered, when the caller wants them;
 * `docs` are the documents `collectDocSegments` gathered, linted with
 * `docRules` (the base style) and never part of the corpus.
 * @param {WalkContext} ctx
 * @param {{ rules: Rule[], config?: ProseConfig, only?: string[] | null, locales?: Segment[], docs?: Segment[], docRules?: Rule[], schemas?: SchemaMap }} options
 * @returns {{ records: ContentRecord[], findings: Finding[] }}
 */
export const lintProject = (ctx, { rules, config = {}, only = null, locales = [], docs = [], docRules = rules, schemas = {} }) => {
  const records = collectRecords(ctx, { config, schemas });
  const defaultLocale = /** @type {string} */ (ctx.config.i18n?.defaultLocale ?? "en");
  const wanted = only ? new Set(only) : null;
  /** @type {Finding[]} */
  const findings = [];
  for (const record of records) {
    if (wanted && !wanted.has(record.file)) continue;
    for (const segment of record.segments)
      for (const hit of lint(segment.text, { rules, lang: record.lang, field: segment.field, model: record.model }))
        findings.push({
          ruleId: hit.ruleId,
          level: hit.level,
          message: hit.message,
          file: record.file,
          offset: rawOffset(segment, hit.start),
          end: rawOffset(segment, hit.end),
          match: hit.match,
          model: record.model,
          slug: record.slug,
          field: segment.field,
          lang: record.lang,
        });
  }
  for (const finding of corpusFindings(records, rules, { config, defaultLocale })) if (!wanted || wanted.has(finding.file)) findings.push(finding);
  for (const segment of locales) {
    if (wanted && !wanted.has(segment.file)) continue;
    for (const hit of lint(segment.text, { rules, lang: segment.lang, field: segment.field, model: segment.model }))
      findings.push({
        ruleId: hit.ruleId,
        level: hit.level,
        message: hit.message,
        file: segment.file,
        offset: segment.start + hit.start,
        end: segment.start + hit.end,
        match: hit.match,
        model: segment.model,
        slug: segment.slug,
        field: segment.field,
        lang: segment.lang,
      });
  }
  for (const segment of docs) {
    if (wanted && !wanted.has(segment.file)) continue;
    for (const hit of lint(segment.text, { rules: docRules, lang: segment.lang, field: segment.field, model: segment.model }))
      findings.push({
        ruleId: hit.ruleId,
        level: hit.level,
        message: hit.message,
        file: segment.file,
        offset: rawOffset(segment, hit.start),
        end: rawOffset(segment, hit.end),
        match: hit.match,
        model: segment.model,
        slug: segment.slug,
        field: segment.field,
        lang: segment.lang,
      });
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.offset - b.offset || a.ruleId.localeCompare(b.ruleId));
  return { records, findings };
};

export { isTranslation };

/**
 * One record that is not on disk yet (a submission about to be written), as
 * the walk would see it, so the same text and template rules answer before
 * the file exists. Corpus-wide rules cannot fire on a record alone.
 * @param {{ model: string, data: Record<string, unknown>, fields: string[], lang?: string, rules: Rule[], config?: ProseConfig, format?: string }} options
 * @returns {Finding[]}
 */
export const lintRecordData = ({ model, data, fields, lang = "en", rules, config = {}, format }) => {
  const slug = String(data.slug ?? "");
  const file = `content/${model}/${slug || "new"}${recordExt(format)}`;
  /** @type {Segment[]} */
  const segments = [];
  /** @type {Record<string, string>} */
  const texts = {};
  for (const field of fields) {
    const value = data[field];
    const items = Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : [];
    const own = items
      .filter((t) => t.trim())
      .map((text, index) => /** @type {Segment} */ ({ file, model, slug, field, lang, kind: Array.isArray(value) ? "item" : "plain", text, start: 0, index }));
    if (!own.length) continue;
    segments.push(...own);
    texts[field] = own.map((s) => s.text).join("\n");
  }
  /** @type {ContentRecord} */
  const record = { model, slug, lang, file, canonical: `${model}/${slug}`, data, declared: fields, fields: texts, segments };
  /** @type {Finding[]} */
  const findings = [];
  for (const segment of segments)
    for (const hit of lint(segment.text, { rules, lang, field: segment.field, model }))
      findings.push({ ruleId: hit.ruleId, level: hit.level, message: hit.message, file, offset: hit.start, end: hit.end, match: hit.match, model, slug, field: segment.field, lang });
  findings.push(...corpusFindings([record], rules.filter((r) => r.extends === "template"), { config }));
  return findings;
};
