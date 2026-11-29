/**
 * A 0 to 100 number per record, higher is worse, that ranks the rewrite
 * queue. Findings, the template rules, the length band of the record's main
 * field and how much anchors it. Never a gate; the weights are provisional.
 */

import { anchorKinds, ownWords } from "./corpus.js";
import { words } from "./tokenizer.js";

/** @import { Finding, Rule, RecordReport } from "./types.ts" */
/** @import { ContentRecord } from "./project.js" */

const MAIN = ["description", "excerpt", "summary", "body"];
const TEXT_TYPES = new Set(["existence", "substitution", "repetition", "untranslated"]);

/** @type {(record: ContentRecord) => string} */
export const mainField = (record) => MAIN.find((f) => record.declared.includes(f)) ?? record.declared[0] ?? "";

/**
 * The length band a project declares for a field on a model, from its `length` rules.
 * @param {Rule[]} rules
 * @param {string} model
 * @param {string} field
 * @param {string} lang
 * @returns {{ min?: number, max?: number } | null}
 */
const bandFor = (rules, model, field, lang) => {
  for (const rule of rules) {
    if (rule.extends !== "length" || rule.unit === "sentence") continue;
    const clauses = Array.isArray(rule.where) ? rule.where : rule.where ? [rule.where] : [{}];
    const clause = clauses.find((w) => (!w.fields || w.fields.includes(field)) && (!w.models || w.models.includes(model)) && (!w.lang || w.lang === lang));
    if (clause) {
      const scale = rule.scale?.[lang] ?? 1;
      return { min: rule.min === undefined ? undefined : Math.round(rule.min * scale), max: rule.max === undefined ? undefined : Math.round(rule.max * scale) };
    }
  }
  return null;
};

/**
 * @param {ContentRecord} record
 * @param {Finding[]} findings the record's own findings
 * @param {Rule[]} rules
 * @returns {RecordReport}
 */
export const scoreRecord = (record, findings, rules) => {
  const byId = new Map(rules.map((r) => [r.id, r]));
  let errors = 0;
  let warnings = 0;
  let template = 0;
  for (const f of findings) {
    const rule = byId.get(f.ruleId);
    const type = rule?.extends ?? "existence";
    if (type === "template") template = Math.max(template, rule?.requires?.length ? 20 : 8);
    else if (TEXT_TYPES.has(type) || (type === "length" && rule?.unit === "sentence"))
      if (f.level === "error") errors++;
      else if (f.level === "warning") warnings++;

  }
  const F = Math.min(30, 10 * errors + 3 * warnings);
  const field = mainField(record);
  const text = record.fields[field] ?? "";
  const w = words(text).length;
  const band = bandFor(rules, record.model, field, record.lang);
  let L = 0;
  if (!text.trim()) L = 25;
  else if (band?.min !== undefined && w < band.min) L = Math.round((25 * (band.min - w)) / band.min);
  else if (band?.max !== undefined && w > band.max) L = Math.round(25 * Math.min(1, (w - band.max) / band.max));
  const anchored = [field === "summary" ? "" : record.fields.summary ?? "", text].join("\n");
  const kinds = anchorKinds(anchored, record.lang, { ignore: ownWords(record) }).length;
  const S = kinds === 0 ? 25 : kinds === 1 ? 12 : 0;
  const score = Math.min(100, F + template + L + S);
  const first = findings.find((f) => f.level === "error") ?? findings[0];
  const note = first?.match ? `"${first.match.slice(0, 48)}"` : first?.message.split(".")[0] ?? "";
  return {
    model: record.model,
    slug: record.slug,
    lang: record.lang,
    file: record.file,
    fields: record.fields,
    findings,
    words: w,
    score,
    terms: { findings: F, template, length: L, specificity: S },
    note,
  };
};

/**
 * Every record scored and ranked worst first.
 * @param {ContentRecord[]} records
 * @param {Finding[]} findings
 * @param {Rule[]} rules
 * @returns {RecordReport[]}
 */
export const rank = (records, findings, rules) => {
  /** @type {Map<string, Finding[]>} */
  const byFile = new Map();
  for (const f of findings) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
  return records.map((r) => scoreRecord(r, byFile.get(r.file) ?? [], rules)).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
};

/**
 * @param {RecordReport[]} reports
 * @param {{ top?: number }} [options]
 * @returns {string[]}
 */
export const formatScores = (reports, { top = 30 } = {}) => {
  /** @type {string[]} */
  const lines = ["score  record                                  words  findings                                 note"];
  for (const r of reports.slice(0, top)) {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const f of r.findings) counts.set(f.ruleId.split("/")[1], (counts.get(f.ruleId.split("/")[1]) ?? 0) + 1);
    const rules = [...counts].map(([id, n]) => (n > 1 ? `${id} x${n}` : id)).join(", ");
    lines.push(`${String(r.score).padStart(5)}  ${`${r.model}/${r.slug}${r.lang === "en" ? "" : ` (${r.lang})`}`.padEnd(38)}  ${String(r.words).padStart(5)}  ${rules.slice(0, 40).padEnd(40)} ${r.note}`);
  }
  /** @type {Map<string, { stub: number, rewrite: number, tweak: number, clean: number }>} */
  const bands = new Map();
  for (const r of reports) {
    const key = r.lang === "en" ? r.model : `${r.model} (${r.lang})`;
    const b = bands.get(key) ?? { stub: 0, rewrite: 0, tweak: 0, clean: 0 };
    if (r.score > 60) b.stub++;
    else if (r.score > 35) b.rewrite++;
    else if (r.score > 15) b.tweak++;
    else b.clean++;
    bands.set(key, b);
  }
  lines.push("");
  for (const [key, b] of bands) lines.push(`${b.stub + b.rewrite + b.tweak + b.clean} ${key}: ${b.stub} stub, ${b.rewrite} rewrite, ${b.tweak} tweak, ${b.clean} clean`);
  lines.push("The score ranks the rewrite queue. It is not a gate and not a target.");
  return lines;
};
