/**
 * Words, sentences and paragraphs of a run of text, each with its offsets, so
 * a rule can point at the exact characters it means. Pure.
 */

/** @import { Token } from "./types.ts" */

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const PLACEHOLDER = /\{[a-zA-Z_][\w.]*\}/g;

const ABBREVIATIONS = {
  en: new Set(["dr", "mr", "mrs", "ms", "st", "vs", "etc", "approx", "min", "max", "km", "av", "r"]),
  pt: new Set(["dr", "dra", "sr", "sra", "av", "r", "prof", "ex", "etc", "min", "max", "km", "no", "nº", "tel"]),
  es: new Set(["dr", "dra", "sr", "sra", "av", "avda", "prof", "etc", "min", "max", "km", "tel", "pág", "aprox"]),
};

/**
 * A per-language table's entry for a tag, its primary subtag, or English.
 * @template T
 * @param {Record<string, T>} table
 * @param {string} lang
 * @returns {T}
 */
export const forLang = (table, lang) => table[lang] ?? table[lang.split("-")[0]] ?? table.en;

/**
 * Every word with its offsets; a `{placeholder}` is not a word.
 * @param {string} text
 * @returns {Token[]}
 */
export const words = (text) => {
  /** @type {Array<[number, number]>} */
  const holes = [];
  for (const m of text.matchAll(PLACEHOLDER)) holes.push([m.index, m.index + m[0].length]);
  /** @type {Token[]} */
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const start = m.index;
    if (holes.some(([a, b]) => start >= a && start < b)) continue;
    out.push({ text: m[0], start, end: start + m[0].length });
  }
  return out;
};

/** @type {(text: string) => number} */
export const wordCount = (text) => words(text).length;

/** A string under four words: a label, a bullet, a title. @type {(text: string) => boolean} */
export const isLabel = (text) => wordCount(text) < 4;

/**
 * Sentences, split after `.`, `!`, `?` or `…` when what follows starts the
 * next one. A period after a short abbreviation or inside a number does not
 * end a sentence.
 * @param {string} text
 * @param {string} [lang]
 * @returns {Token[]}
 */
export const sentences = (text, lang = "en") => {
  const abbreviations = forLang(ABBREVIATIONS, lang);
  /** @type {Token[]} */
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") continue;
    let end = i + 1;
    while (end < text.length && /[.!?…"'”’)]/.test(text[end])) end++;
    const rest = text.slice(end);
    const gap = /^\s+/.exec(rest);
    const atEnd = rest.trim() === "";
    if (!atEnd && !gap) continue;
    if (ch === "." && !atEnd) {
      const before = /(\p{L}+)$/u.exec(text.slice(start, i));
      const word = before?.[1].toLowerCase() ?? "";
      if (abbreviations.has(word)) continue;
      if (/\d$/.test(text.slice(start, i)) && /^\s*\d/.test(rest)) continue;
      const next = rest.trimStart()[0] ?? "";
      if (next && !/[\p{Lu}\p{N}"'“‘(\[]/u.test(next)) continue;
    }
    push(start, end);
    start = end + (gap ? gap[0].length : 0);
    i = start - 1;
  }
  if (start < text.length) push(start, text.length);
  return out;

  /** @param {number} a @param {number} b */
  function push(a, b) {
    const raw = text.slice(a, b);
    const lead = raw.length - raw.trimStart().length;
    const trail = raw.length - raw.trimEnd().length;
    if (raw.trim()) out.push({ text: raw.trim(), start: a + lead, end: b - trail });
  }
};

/**
 * Paragraphs: runs of text between blank lines.
 * @param {string} text
 * @returns {Token[]}
 */
export const paragraphs = (text) => {
  /** @type {Token[]} */
  const out = [];
  const re = /\n[ \t]*\n/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    push(start, m.index);
    start = m.index + m[0].length;
  }
  push(start, text.length);
  return out;

  /** @param {number} a @param {number} b */
  function push(a, b) {
    const raw = text.slice(a, b);
    const lead = raw.length - raw.trimStart().length;
    const trail = raw.length - raw.trimEnd().length;
    if (raw.trim()) out.push({ text: raw.trim(), start: a + lead, end: b - trail });
  }
};
