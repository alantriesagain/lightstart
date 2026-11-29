/**
 * Numbers with no level attached: what a record reuses, how its sentences run,
 * and what a whole model's records keep reaching for. The corpus rules read
 * the same tables with a threshold; the guide prints the top of them.
 */

import { grams, ownWords, stopwords } from "./corpus.js";
import { sentences, words } from "./tokenizer.js";

/** @import { ContentRecord } from "./project.js" */

/**
 * @typedef {{
 *   model: string, slug: string, lang: string, file: string,
 *   words: Record<string, number>, total: number, sentences: number, meanSentence: number, spreadSentence: number,
 *   repeated: Array<[string, number]>, opener: string, uniqueShare: number,
 * }} RecordStats
 */

/**
 * @typedef {{
 *   model: string, lang: string, records: number,
 *   words: Array<[string, number, number]>, phrases: Array<[string, number, number]>,
 *   openers: Array<[string, number]>, lengths: Record<string, { min: number, median: number, max: number }>,
 * }} ModelStats
 */

/** @type {(xs: number[]) => number} */
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** @type {(xs: number[]) => number} */
const spread = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
/** @type {(xs: number[]) => number} */
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** @type {(text: string, lang: string) => string[]} */
const contentWords = (text, lang) => {
  const stop = stopwords(lang);
  return words(text).map((w) => w.text.toLowerCase().replace(/^[’']+|[’']+$/g, "")).filter((w) => w.length > 2 && !stop.has(w) && !/^\d+$/.test(w));
};

/**
 * @param {ContentRecord[]} records
 * @returns {{ records: RecordStats[], models: ModelStats[] }}
 */
export const computeStats = (records) => {
  /** @type {Map<string, ContentRecord[]>} */
  const groups = new Map();
  for (const r of records) groups.set(`${r.model}:${r.lang}`, [...(groups.get(`${r.model}:${r.lang}`) ?? []), r]);

  /** @type {Map<string, Map<string, number>>} */
  const wordDocs = new Map();
  for (const [key, group] of groups) {
    /** @type {Map<string, number>} */
    const docs = new Map();
    for (const r of group)
      for (const w of new Set(contentWords(Object.values(r.fields).join("\n"), r.lang))) docs.set(w, (docs.get(w) ?? 0) + 1);
    wordDocs.set(key, docs);
  }

  /** @type {RecordStats[]} */
  const perRecord = records.map((r) => {
    const text = Object.values(r.fields).join("\n");
    const all = contentWords(text, r.lang);
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const w of all) counts.set(w, (counts.get(w) ?? 0) + 1);
    const lens = sentences(text, r.lang).map((s) => words(s.text).length);
    const docs = wordDocs.get(`${r.model}:${r.lang}`) ?? new Map();
    const own = new Set(all);
    const unique = [...own].filter((w) => (docs.get(w) ?? 0) <= 1).length;
    const main = r.fields.description ?? r.fields.excerpt ?? r.fields.summary ?? r.fields.body ?? "";
    return {
      model: r.model,
      slug: r.slug,
      lang: r.lang,
      file: r.file,
      words: Object.fromEntries(Object.entries(r.fields).map(([f, t]) => [f, words(t).length])),
      total: words(text).length,
      sentences: lens.length,
      meanSentence: Math.round(mean(lens) * 10) / 10,
      spreadSentence: Math.round(spread(lens) * 10) / 10,
      repeated: [...counts].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]),
      opener: words(main)[0]?.text ?? "",
      uniqueShare: own.size ? Math.round((unique / own.size) * 100) / 100 : 0,
    };
  });

  /** @type {ModelStats[]} */
  const perModel = [];
  for (const [key, group] of groups) {
    const [model, lang] = key.split(":");
    const docs = wordDocs.get(key) ?? new Map();
    /** @type {Map<string, number>} */
    const phraseDocs = new Map();
    /** @type {Map<string, number>} */
    const openers = new Map();
    /** @type {Record<string, number[]>} */
    const lengths = {};
    for (const r of group) {
      const ignore = new Set(ownWords(r).flatMap((v) => words(v).map((w) => w.text.toLowerCase())));
      for (const g of grams(Object.values(r.fields).join("\n"), r.lang, ignore)) phraseDocs.set(g, (phraseDocs.get(g) ?? 0) + 1);
      const main = r.fields.description ?? r.fields.excerpt ?? r.fields.summary ?? r.fields.body ?? "";
      const opener = words(main)[0]?.text.toLowerCase();
      if (opener) openers.set(opener, (openers.get(opener) ?? 0) + 1);
      for (const [f, t] of Object.entries(r.fields)) (lengths[f] ??= []).push(words(t).length);
    }
    const n = group.length;
    const top = (/** @type {Map<string, number>} */ m, /** @type {number} */ limit, /** @type {number} */ atLeast) =>
      [...m].filter(([, c]) => c >= atLeast).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([w, c]) => /** @type {[string, number, number]} */ ([w, c, Math.round((c / n) * 100)]));
    perModel.push({
      model,
      lang,
      records: n,
      words: top(docs, 40, 2),
      phrases: top(phraseDocs, 30, 2).filter(([g]) => !top(phraseDocs, 30, 2).some(([h, c]) => h !== g && h.includes(g) && c >= (phraseDocs.get(g) ?? 0))),
      openers: [...openers].sort((a, b) => b[1] - a[1]).slice(0, 10),
      lengths: Object.fromEntries(Object.entries(lengths).map(([f, xs]) => [f, { min: Math.min(...xs), median: median(xs), max: Math.max(...xs) }])),
    });
  }
  return { records: perRecord, models: perModel };
};

/**
 * @param {{ records: RecordStats[], models: ModelStats[] }} stats
 * @param {{ model?: string, record?: string, lang?: string }} [filter]
 * @returns {string[]}
 */
export const formatStats = (stats, { model, record, lang } = {}) => {
  /** @type {string[]} */
  const lines = [];
  if (record) {
    for (const r of stats.records.filter((x) => x.slug === record && (!lang || x.lang === lang))) {
      lines.push(`${r.model}/${r.slug} (${r.lang})`);
      lines.push(`  words       ${Object.entries(r.words).map(([f, n]) => `${f} ${n}`).join(" · ")} · total ${r.total}`);
      lines.push(`  sentences   ${r.sentences}, mean ${r.meanSentence} words, spread ${r.spreadSentence}`);
      lines.push(`  opener      ${r.opener}`);
      lines.push(`  reused      ${r.repeated.length ? r.repeated.map(([w, n]) => `${w} ×${n}`).join(", ") : "nothing"}`);
      lines.push(`  unique      ${Math.round(r.uniqueShare * 100)}% of its content words appear in no other ${r.model}`);
    }
    return lines;
  }
  for (const m of stats.models.filter((x) => (!model || x.model === model) && (!lang || x.lang === lang))) {
    lines.push(`${m.model} (${m.lang}): ${m.records} records`);
    lines.push(`  spent words   ${m.words.map(([w, c, p]) => `${w} ${c} (${p}%)`).join(" · ")}`);
    lines.push(`  spent phrases ${m.phrases.map(([g, c, p]) => `"${g}" ${c} (${p}%)`).join(" · ")}`);
    lines.push(`  openers       ${m.openers.map(([w, c]) => `${w} ${c}`).join(" · ")}`);
    for (const [f, l] of Object.entries(m.lengths)) lines.push(`  ${f.padEnd(13)} ${l.min} to ${l.max} words, median ${l.median}`);
    lines.push("");
  }
  return lines;
};
