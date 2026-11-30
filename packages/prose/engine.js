/**
 * The lint of one run of text against a style: which rules apply to this
 * field in this language, and where each one fires. Pure; the caller maps the
 * hits back to a file.
 */

import { isLabel, sentences, words } from "./tokenizer.js";

/** @import { Hit, Level, Rule, Where } from "./types.ts" */

const BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
const BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";

/** @type {Map<string, RegExp>} */
const cache = new Map();

/**
 * One regex for a rule's tokens. A token is a regex source; `nonword` drops
 * the word boundaries, `ignorecase` defaults on.
 * @param {string[]} tokens
 * @param {{ ignorecase?: boolean, nonword?: boolean }} [options]
 * @returns {RegExp}
 */
export const compile = (tokens, options) => {
  const ignorecase = options?.ignorecase ?? true;
  const nonword = options?.nonword ?? false;
  const key = `${ignorecase ? "i" : ""}${nonword ? "n" : ""}:${tokens.join("\u0000")}`;
  let re = cache.get(key);
  if (!re) {
    const alternation = [...tokens].sort((a, b) => b.length - a.length).map((t) => `(?:${t})`).join("|");
    const source = nonword ? alternation : `${BOUNDARY_BEFORE}(?:${alternation})${BOUNDARY_AFTER}`;
    re = new RegExp(source, `gu${ignorecase ? "i" : ""}`);
    cache.set(key, re);
  }
  re.lastIndex = 0;
  return re;
};

/**
 * @param {Where | Where[] | undefined} where
 * @returns {Where[]}
 */
const clauses = (where) => (where === undefined ? [{}] : Array.isArray(where) ? where : [where]);

/**
 * The level a rule runs at for this text, or null when it does not apply.
 * The first matching `where` clause wins.
 * @param {Rule} rule
 * @param {{ lang: string, field?: string, model?: string, label: boolean }} ctx
 * @returns {Level | null}
 */
export const levelFor = (rule, { lang, field, model, label }) => {
  for (const w of clauses(rule.where)) {
    if (w.lang && w.lang !== lang) continue;
    if (w.models && (!model || !w.models.includes(model))) continue;
    if (w.fields && (!field || !w.fields.includes(field))) continue;
    if (w.scope === "label" && !label) continue;
    if (w.scope === "sentence" && label) continue;
    return w.level ?? rule.level ?? "warning";
  }
  return null;
};

/** @type {(message: string, match: string, swap?: string) => string} */
const wording = (message, match, swap) => message.replace(/%s/g, swap ?? match).replace(/%m/g, match);

/**
 * @param {Rule} rule
 * @param {Level} level
 * @param {string} text
 * @returns {Hit[]}
 */
const existence = (rule, level, text) => {
  if (!rule.tokens?.length) return [];
  const re = compile(rule.tokens, rule);
  const skip = rule.exceptions?.length ? compile(rule.exceptions, rule) : null;
  /** @type {Hit[]} */
  const hits = [];
  for (const m of text.matchAll(re)) {
    const match = m[0];
    if (skip) {
      skip.lastIndex = 0;
      if (skip.test(match)) continue;
    }
    hits.push({ ruleId: rule.id, level, message: wording(rule.message, match), start: m.index, end: m.index + match.length, match });
  }
  return hits;
};

/**
 * @param {Rule} rule
 * @param {Level} level
 * @param {string} text
 * @returns {Hit[]}
 */
const substitution = (rule, level, text) => {
  /** @type {Hit[]} */
  const hits = [];
  for (const [pattern, swap] of Object.entries(rule.swap ?? {})) {
    const re = compile([pattern], rule);
    for (const m of text.matchAll(re))
      hits.push({ ruleId: rule.id, level, message: wording(rule.message, m[0], swap), start: m.index, end: m.index + m[0].length, match: m[0] });
  }
  return hits.sort((a, b) => a.start - b.start);
};

/**
 * @param {Rule} rule
 * @param {Level} level
 * @param {string} text
 * @returns {Hit[]}
 */
const repetition = (rule, level, text) => {
  const allow = new Set((rule.exceptions ?? []).map((w) => w.toLowerCase()));
  /** @type {Hit[]} */
  const hits = [];
  const all = words(text);
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1];
    const b = all[i];
    if (a.text.toLowerCase() !== b.text.toLowerCase()) continue;
    if (a.text.length < 2 || allow.has(a.text.toLowerCase())) continue;
    if (/\S/.test(text.slice(a.end, b.start).replace(/\s/g, ""))) continue;
    hits.push({ ruleId: rule.id, level, message: wording(rule.message, a.text), start: a.start, end: b.end, match: text.slice(a.start, b.end) });
  }
  return hits;
};

/**
 * @param {Rule} rule
 * @param {Level} level
 * @param {string} text
 * @param {string} lang
 * @returns {Hit[]}
 */
const length = (rule, level, text, lang) => {
  /** @type {Hit[]} */
  const hits = [];
  if (rule.unit === "sentence") {
    for (const s of sentences(text, lang)) {
      const n = words(s.text).length;
      if (rule.max !== undefined && n > rule.max)
        hits.push({ ruleId: rule.id, level, message: wording(rule.message, String(n)), start: s.start, end: s.end, match: s.text });
    }
    return hits;
  }
  const n = words(text).length;
  if ((rule.min !== undefined && n < rule.min) || (rule.max !== undefined && n > rule.max))
    hits.push({ ruleId: rule.id, level, message: wording(rule.message, String(n)), start: 0, end: text.length, match: text });
  return hits;
};

/**
 * Lint one run of text. Record and corpus rule types are not text rules and
 * are skipped here; `corpus.js` runs them.
 * @param {string} text
 * @param {{ rules: Rule[], lang?: string, field?: string, model?: string }} options
 * @returns {Hit[]}
 */
export const lint = (text, { rules, lang = "en", field, model }) => {
  if (!text.trim()) return [];
  const label = isLabel(text);
  /** @type {Hit[]} */
  const hits = [];
  for (const rule of rules) {
    const level = levelFor(rule, { lang, field, model, label });
    if (!level) continue;
    if (rule.extends === "existence") hits.push(...existence(rule, level, text));
    else if (rule.extends === "substitution") hits.push(...substitution(rule, level, text));
    else if (rule.extends === "repetition") hits.push(...repetition(rule, level, text));
    else if (rule.extends === "length") hits.push(...length(rule, level, text, lang));
  }
  return hits.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
  });
};
