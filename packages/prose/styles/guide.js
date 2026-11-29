/**
 * The style as a one-page writing brief for one language: the voice, the
 * glossary, what a field does, what not to do (the error-level rules), what
 * the corpus has already spent, and the reference records, source beside
 * translation. Handed to whoever writes next, person or model.
 */

/** @import { Rule, Voice } from "../types.ts" */
/** @import { ModelStats } from "../stats.js" */

/**
 * @typedef {{ model: string, slug: string, source: Record<string, string>, target?: Record<string, string> | null }} Reference
 */

/** @type {(rule: Rule) => string} */
const plainMessage = (rule) => rule.message.replace(/["“]?%[smn]["”]?/g, "").replace(/:\s*\./g, ".").replace(/\s{2,}/g, " ").replace(/\s+([.,;])/g, "$1").trim();

/** @type {(tokens: string[] | undefined) => string} */
const plainTokens = (tokens) => (tokens ?? []).filter((t) => !/[\\[\]()|*+?{}]/.test(t)).slice(0, 14).join(", ");

/** @type {(fields: Record<string, string>) => string} */
const mainText = (fields) => (fields.description ?? fields.excerpt ?? fields.summary ?? fields.body ?? "").replace(/\s+/g, " ").trim();

/**
 * @param {{ rules: Rule[], stats?: ModelStats[], voice?: Voice, lang?: string, defaultLocale?: string, references?: Reference[], appName?: string }} options
 * @returns {string}
 */
export const renderGuide = ({ rules, stats = [], voice, lang = "en", defaultLocale = "en", references = [], appName = "this app" }) => {
  const translating = lang !== defaultLocale;
  const lines = [`Writing for ${appName}${translating ? ` in ${lang}` : ""}`, ""];
  lines.push(translating
    ? `You are translating what somebody who lives here wrote for a friend. Keep the facts, the order and the length; change the language, not the content.`
    : "You are writing why somebody who lives here would tell a friend to go. Plain sentences, one idea each. Dry is fine.");
  lines.push("");

  if (voice) {
    lines.push("Voice");
    if (voice.person) lines.push(`  Second person: ${voice.person}.`);
    if (voice.register) lines.push(`  Register: ${voice.register}.`);
    for (const r of voice.rules ?? []) lines.push(`  ${r}`);
    if (voice.avoid?.length) lines.push(`  Never: ${voice.avoid.join(", ")}.`);
    lines.push("");
    if (voice.glossary?.length) lines.push("Words that stay as they are", `  ${voice.glossary.join(", ")}`, "");
  }

  const bands = rules.filter((r) => r.extends === "length" && r.unit !== "sentence");
  if (bands.length) {
    lines.push("Length");
    for (const r of bands) {
      const clauses = Array.isArray(r.where) ? r.where : r.where ? [r.where] : [];
      const fields = [...new Set(clauses.flatMap((w) => w.fields ?? []))].join(", ");
      const models = [...new Set(clauses.flatMap((w) => w.models ?? []))].join(", ");
      const scale = r.scale?.[lang] ?? 1;
      const min = Math.round((r.min ?? 0) * scale);
      lines.push(`  ${fields}${models ? ` (${models})` : ""}: ${min}${r.max ? ` to ${Math.round(r.max * scale)}` : " or more"} words.`);
    }
    lines.push("  At least one anchor: a time, a night, a price, a street or the thing next door.", "");
  }

  lines.push("Do not");
  for (const r of rules) {
    const level = r.level ?? (Array.isArray(r.where) ? r.where.find((w) => w.level)?.level : r.where?.level);
    if (level !== "error" || r.extends === "untranslated") continue;
    const tokens = plainTokens(r.tokens);
    lines.push(`  ${plainMessage(r)}${tokens ? ` (${tokens})` : ""}`);
  }
  lines.push("");

  const soft = rules.filter((r) => (r.level ?? "warning") === "warning" && r.extends === "existence" && r.tokens);
  if (soft.length) {
    lines.push("Watch");
    for (const r of soft) lines.push(`  ${plainMessage(r)} (${plainTokens(r.tokens)})`);
    lines.push("");
  }

  for (const m of stats) {
    if (!m.phrases.length && !m.words.length) continue;
    lines.push(`Already spent in ${m.records} ${m.model}s (${m.lang})`);
    lines.push(`  words: ${m.words.slice(0, 20).map(([w, c]) => `${w} ${c}`).join(", ")}`);
    lines.push(`  phrases: ${m.phrases.slice(0, 12).map(([g, c]) => `"${g}" ${c}`).join(", ")}`);
    lines.push("  These are already used. Reach for what this place has that the others do not.", "");
  }

  if (references.length) {
    lines.push(translating ? "How it sounds, source and translation" : "A few that work");
    for (const ref of references) {
      lines.push(`  ${ref.model}/${ref.slug}`);
      lines.push(`    ${defaultLocale}: "${mainText(ref.source)}"`);
      if (ref.target) lines.push(`    ${lang}: "${mainText(ref.target)}"`);
    }
    lines.push("");
  }

  if (translating) lines.push("A translation file is a translation, not the source text. Place names, street names and the glossary stay as they are.");
  lines.push("The score ranks what to rewrite next. It is not a target: a sentence with a time in it is not better than a sentence that needed none.");
  return lines.join("\n");
};
