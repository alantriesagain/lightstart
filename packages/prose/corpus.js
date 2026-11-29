/**
 * The rules a single field cannot answer: whether a record is a stub, whether
 * anything anchors it, what it shares with every other record of its model,
 * and whether a translation file is still the source text.
 */

import { levelFor } from "./engine.js";
import { rawOffset } from "./project.js";
import { forLang, words } from "./tokenizer.js";

/** @import { Finding, Level, ProseConfig, Rule, Segment } from "./types.ts" */
/** @import { ContentRecord } from "./project.js" */

const STOPWORDS = {
  en: new Set("the a an and or of to in on at from by with for as is are was were be it its this that these those there here you your we our they their he she his her not no but so if then than too very can will just also into over under out up down off more most some any all each both few other such only own same".split(" ")),
  pt: new Set("o a os as um uma uns umas e ou de do da dos das em no na nos nas num numa por para com sem que se não é são foi era ser está estão tem têm há ao à aos às pelo pela pelos pelas seu sua seus suas este esta esse essa isso isto aqui ali lá mais menos muito pouco também já ainda como quando onde quem antes depois desde até entre sobre durante enquanto porque embora mas nem todo toda todos todas cada outro outra outros outras mesmo mesma algo alguém nada ninguém você te".split(" ")),
  es: new Set("el la los las un una unos unas y o u de del al en con sin por para que se no es son fue era ser está están hay su sus este esta esto ese esa eso aquí acá allí ahí más menos muy poco también ya aún como cuando donde quien lo le les te tu mi nos así antes después desde hasta entre sobre hacia tras durante mientras porque aunque pero sino ni todo toda todos todas cada otro otra otros otras mismo misma algo alguien nada nadie tiene tienen hace".split(" ")),
};

const ANCHORS = {
  en: {
    number: [/\d/, /\b(?:first|second|third)\b/i, /\b\d+(?:st|nd|rd|th)\b/i],
    time: [/\b\d{1,2}(?::\d{2})?\s?(?:am|pm|h)\b/i, /\b(?:noon|midnight|sunrise|sunset|morning|afternoon|evening|weekday|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i],
    price: [/R\$/, /\b(?:free|cover|cash|ticket|tickets|entry fee|paid)\b/i],
    direction: [/\b(?:north|south|east|west|up from|down from|behind|below|above|between|past|beside|next to|opposite|a block|blocks? from|at the (?:top|end|foot|base) of|end of|inside|across from)\b/i],
  },
  pt: {
    number: [/\d/, /\b(?:primeir[oa]|segund[oa]|terceir[oa])\b/i],
    time: [/\b\d{1,2}(?::\d{2})?\s?h\b/i, /\b(?:manhã|tarde|pôr do sol|nascer do sol|meio-dia|meia-noite|segunda|terça|quarta|quinta|sexta|sábado|domingo|fim de semana|fins de semana)\b/i],
    price: [/R\$/, /\b(?:grátis|de graça|entrada|ingresso|couvert|dinheiro|pago)\b/i],
    direction: [/\b(?:norte|sul|leste|oeste|atrás|abaixo|acima|entre|ao lado|a uma quadra|quadras? d[aeo]|no fim d[aeo]|no alto d[aeo]|em frente|dentro)\b/i],
  },
  es: {
    number: [/\d/, /\b(?:primer[oa]?|segund[oa]|tercer[oa]?)\b/i],
    time: [/\b\d{1,2}(?::\d{2})?\s?(?:h|hs)\b/i, /\b(?:mañana|tarde|atardecer|amanecer|mediodía|medianoche|lunes|martes|miércoles|jueves|viernes|sábado|domingo|fin de semana|fines de semana)\b/i],
    price: [/R\$|\$/, /\b(?:gratis|entrada|boleto|efectivo|cover|pago|plata)\b/i],
    direction: [/\b(?:norte|sur|este|oeste|detrás|debajo|arriba|entre|al lado|a una cuadra|cuadras? de|al final de|al fondo de|frente a|adentro|dentro|encima)\b/i],
  },
};

/** @type {(lang: string) => Set<string>} */
export const stopwords = (lang) => forLang(STOPWORDS, lang);

/**
 * The kinds of anchor a text carries: a number, a time or day, a price word,
 * a direction word, and a proper noun that is not the record's own name or
 * neighbourhood.
 * @param {string} text
 * @param {string} lang
 * @param {{ ignore?: string[] }} [options]
 * @returns {string[]}
 */
export const anchorKinds = (text, lang, { ignore = [] } = {}) => {
  const table = forLang(ANCHORS, lang);
  const kinds = Object.entries(table).filter(([, res]) => res.some((re) => re.test(text))).map(([kind]) => kind);
  const skip = new Set(ignore.flatMap((s) => words(s).map((w) => w.text.toLowerCase())));
  skip.add("rio");
  const all = words(text);
  for (let i = 1; i < all.length; i++) {
    const w = all[i];
    const prev = all[i - 1];
    const sentenceStart = /[.!?…]\s*$/.test(text.slice(prev.end, w.start)) || /\n/.test(text.slice(prev.end, w.start));
    if (sentenceStart) continue;
    if (!/^\p{Lu}/u.test(w.text) || skip.has(w.text.toLowerCase())) continue;
    if (table.time.some((re) => re.test(w.text))) continue;
    kinds.push("proper");
    break;
  }
  return kinds;
};

/**
 * Where a phrase first appears in a record, as a file offset.
 * @param {ContentRecord} record
 * @param {RegExp} re
 * @returns {{ segment: Segment, start: number, end: number } | null}
 */
const locate = (record, re) => {
  for (const segment of record.segments) {
    re.lastIndex = 0;
    const m = re.exec(segment.text);
    if (m) return { segment, start: m.index, end: m.index + m[0].length };
  }
  return null;
};

/**
 * @param {ContentRecord} record
 * @param {Rule} rule
 * @param {Level} level
 * @param {string} message
 * @param {{ segment: Segment, start: number, end: number } | null} at
 * @param {string} [match]
 * @returns {Finding}
 */
const finding = (record, rule, level, message, at, match = "") => ({
  ruleId: rule.id,
  level,
  message,
  file: record.file,
  offset: at ? rawOffset(at.segment, at.start) : 0,
  end: at ? rawOffset(at.segment, at.end) : 0,
  match,
  model: record.model,
  slug: record.slug,
  field: at?.segment.field,
  lang: record.lang,
});

/** @type {(s: string) => string} */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words a record is named by, which no rule counts against it. @type {(record: ContentRecord) => string[]} */
export const ownWords = (record) => ["name", "title", "neighborhood", "city", "category", "venueName"].map((k) => String(record.data[k] ?? "")).filter(Boolean);

/** @type {(record: ContentRecord, rule: Rule) => string} */
const fieldOf = (_record, rule) => {
  const clauses = Array.isArray(rule.where) ? rule.where : rule.where ? [rule.where] : [];
  return clauses.find((w) => w.fields?.length)?.fields?.[0] ?? "summary";
};

/**
 * @param {ContentRecord[]} records
 * @param {Rule} rule
 * @param {ProseConfig} config
 * @returns {Finding[]}
 */
const template = (records, rule, config) => {
  const pending = new Set(config.pending ?? []);
  /** @type {Finding[]} */
  const out = [];
  for (const record of records) {
    const field = fieldOf(record, rule);
    const level = levelFor(rule, { lang: record.lang, model: record.model, field, label: false });
    if (!level) continue;
    const effective = pending.has(record.slug) && level === "error" ? "warning" : level;
    const suffix = pending.has(record.slug) ? " (pending: listed in light.prose.pending)" : "";
    const missing = (rule.requires ?? []).find((f) => !record.fields[f]?.trim());
    if (missing) {
      const at = locate(record, /[\s\S]/) ?? null;
      out.push(finding(record, rule, effective, `${rule.message.replace(/%s/g, missing)}${suffix}`, at));
      continue;
    }
    const text = record.fields[field];
    if (!text) continue;
    const filled = (rule.patterns ?? []).map((p) => p.replace(/\{\{(\w+)\}\}/g, (_, k) => escape(String(record.data[k] ?? ""))));
    const hit = filled.find((p) => new RegExp(p, "iu").test(text.trim()));
    if (!hit) continue;
    const at = record.segments.find((s) => s.field === field) ?? null;
    out.push(finding(record, rule, effective, `${rule.message.replace(/%s/g, text.trim().replace(/\.$/, ""))}${suffix}`, at ? { segment: at, start: 0, end: at.text.length } : null, text.trim()));
  }
  return out;
};

/**
 * @param {ContentRecord[]} records
 * @param {Rule} rule
 * @returns {Finding[]}
 */
const specificity = (records, rule) => {
  /** @type {Finding[]} */
  const out = [];
  for (const record of records) {
    const clauses = Array.isArray(rule.where) ? rule.where : rule.where ? [rule.where] : [{}];
    const clause = clauses.find((w) => (!w.models || w.models.includes(record.model)) && (!w.lang || w.lang === record.lang));
    if (!clause) continue;
    const level = clause.level ?? rule.level ?? "warning";
    const fields = clause.fields ?? Object.keys(record.fields);
    const text = fields.map((f) => record.fields[f] ?? "").join("\n");
    if (words(text).length < (rule.min ?? 12)) continue;
    const kinds = anchorKinds(text, record.lang, { ignore: ownWords(record) });
    if (kinds.length >= (rule.max ?? 1)) continue;
    const at = record.segments.find((s) => fields.includes(s.field)) ?? null;
    out.push(finding(record, rule, level, rule.message, at ? { segment: at, start: 0, end: 0 } : null));
  }
  return out;
};

/**
 * Content n-grams of a text, lowercase, with the grams made only of stopwords
 * or touching an ignored word dropped.
 * @param {string} text
 * @param {string} lang
 * @param {Set<string>} ignore
 * @returns {Set<string>}
 */
export const grams = (text, lang, ignore = new Set()) => {
  const stop = stopwords(lang);
  const raw = words(text);
  const all = raw.map((w) => w.text.toLowerCase().replace(/^[’']+|[’']+$/g, ""));
  /** @type {Set<string>} */
  const out = new Set();
  for (const n of [2, 3])
    for (let i = 0; i + n <= all.length; i++) {
      const slice = all.slice(i, i + n);
      if (slice.every((w) => stop.has(w))) continue;
      if (slice.some((w) => ignore.has(w) || /^\d+$/.test(w))) continue;
      const content = raw.slice(i, i + n).filter((w) => !stop.has(w.text.toLowerCase()));
      if (content.length && content.every((w) => /^\p{Lu}/u.test(w.text))) continue;
      out.add(slice.join(" "));
    }
  return out;
};

/**
 * @param {ContentRecord[]} records
 * @param {Rule} rule
 * @returns {Finding[]}
 */
const repetitionAcross = (records, rule) => {
  /** @type {Finding[]} */
  const out = [];
  /** @type {Map<string, ContentRecord[]>} */
  const groups = new Map();
  for (const record of records) {
    const level = levelFor(rule, { lang: record.lang, model: record.model, label: false });
    if (!level) continue;
    const key = `${record.model}:${record.lang}`;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  const share = rule.share ?? 0.08;
  const floor = rule.min ?? 4;
  const exempt = (rule.exempt ?? []).map((p) => new RegExp(p, "iu"));
  const families = (rule.families ?? []).map((p) => new RegExp(p, "iu"));
  for (const [key, group] of groups) {
    const model = key.split(":")[0];
    /** @type {Map<string, number>} */
    const counts = new Map();
    /** @type {Map<string, Set<string>>} */
    const perRecord = new Map();
    /** @type {Map<string, Set<number>>} */
    const familyHits = new Map();
    for (const record of group) {
      const ignore = new Set(ownWords(record).flatMap((v) => words(v).map((w) => w.text.toLowerCase())));
      const text = Object.values(record.fields).join("\n");
      const own = grams(text, record.lang, ignore);
      perRecord.set(record.file, own);
      for (const g of own) counts.set(g, (counts.get(g) ?? 0) + 1);
      families.forEach((re, i) => {
        if (re.test(text)) familyHits.set(String(i), (familyHits.get(String(i)) ?? new Set()).add(group.indexOf(record)));
      });
    }
    const threshold = Math.max(floor, Math.ceil(group.length * share));
    const stock = [...counts].filter(([g, n]) => n >= threshold && !exempt.some((re) => re.test(g))).map(([g]) => g);
    const longest = stock.filter((g) => !stock.some((h) => h !== g && h.includes(g)));
    for (const record of group) {
      const level = /** @type {Level} */ (levelFor(rule, { lang: record.lang, model: record.model, label: false }));
      const own = perRecord.get(record.file) ?? new Set();
      /** @type {Set<string>} */
      const seen = new Set();
      for (const g of longest) {
        if (!own.has(g) || seen.has(g)) continue;
        seen.add(g);
        const n = (counts.get(g) ?? 1) - 1;
        const re = new RegExp(g.split(" ").map(escape).join("\\W+"), "iu");
        out.push(finding(record, rule, level, rule.message.replace(/%s/g, g).replace(/%n/g, String(n)).replace(/%m/g, model), locate(record, re), g));
      }
      families.forEach((re, i) => {
        const hits = familyHits.get(String(i));
        if (!hits || !hits.has(group.indexOf(record))) return;
        if (hits.size < Math.max(3, Math.ceil(group.length * (rule.share ?? 0.08) * 0.6))) return;
        const at = locate(record, re);
        const phrase = at ? at.segment.text.slice(at.start, at.end) : re.source;
        if (seen.has(phrase.toLowerCase())) return;
        out.push(finding(record, rule, level, rule.message.replace(/%s/g, phrase).replace(/%n/g, String(hits.size - 1)).replace(/%m/g, model), at, phrase));
      });
    }
  }
  return out;
};

/** @type {(s: string) => string} */
const normal = (s) => s.replace(/\s+/g, " ").replace(/["“”'‘’]/g, "").trim().toLowerCase();

/**
 * @param {ContentRecord[]} records
 * @param {Rule} rule
 * @param {string} defaultLocale
 * @returns {Finding[]}
 */
const untranslated = (records, rule, defaultLocale) => {
  /** @type {Finding[]} */
  const out = [];
  const canonical = new Map(records.filter((r) => r.lang === defaultLocale).map((r) => [r.canonical, r]));
  for (const record of records) {
    if (record.lang === defaultLocale) continue;
    const source = canonical.get(record.canonical);
    if (!source) continue;
    for (const [field, text] of Object.entries(record.fields)) {
      const level = levelFor(rule, { lang: record.lang, model: record.model, field, label: false });
      if (!level) continue;
      const original = source.fields[field];
      if (!original || normal(original) !== normal(text)) continue;
      const min = ["name", "title"].includes(field) ? Math.max(rule.min ?? 3, 4) : rule.min ?? 3;
      if (words(text).length < min) continue;
      const at = record.segments.find((s) => s.field === field) ?? null;
      out.push(finding(record, rule, level, rule.message, at ? { segment: at, start: 0, end: at.text.length } : null, text));
    }
  }
  return out;
};

/**
 * The records a rule checks: all of them, less those its `skip` names by a
 * field of the canonical record, so a translation file goes with its record.
 * @param {ContentRecord[]} records
 * @param {Rule} rule
 * @param {string} defaultLocale
 * @returns {ContentRecord[]}
 */
const checkedBy = (records, rule, defaultLocale) => {
  const skip = Object.entries(rule.skip ?? {});
  if (!skip.length) return records;
  const source = new Map(records.filter((r) => r.lang === defaultLocale).map((r) => [r.canonical, r.data]));
  return records.filter((r) => {
    const data = source.get(r.canonical) ?? r.data;
    return !skip.some(([field, values]) => values.includes(String(data[field] ?? "")));
  });
};

/**
 * @param {ContentRecord[]} records
 * @param {Rule[]} rules
 * @param {{ config?: ProseConfig, defaultLocale?: string }} [options]
 * @returns {Finding[]}
 */
export const corpusFindings = (records, rules, { config = {}, defaultLocale = "en" } = {}) => {
  /** @type {Finding[]} */
  const out = [];
  for (const rule of rules) {
    const checked = checkedBy(records, rule, defaultLocale);
    if (rule.extends === "template") out.push(...template(checked, rule, config));
    else if (rule.extends === "specificity") out.push(...specificity(checked, rule));
    else if (rule.extends === "repetition-across") out.push(...repetitionAcross(checked, rule));
    else if (rule.extends === "untranslated") out.push(...untranslated(checked, rule, defaultLocale));
  }

  return out;
};
