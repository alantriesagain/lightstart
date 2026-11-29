/**
 * The style a project lints with: the built-in styles it names, its own
 * `prose/<name>.js` modules, and the one-line lists in `light.prose.vocab`.
 * `levels` overrides a rule's level or turns it off.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import base from "./base/index.js";

/** @import { Level, ProseConfig, Rule, Style, Voice } from "../types.ts" */

const BUILT_IN = { base };

/**
 * @param {{ projectDir: string, config?: ProseConfig }} options
 * @returns {Promise<{ style: Style, warnings: string[] }>}
 */
export const loadStyles = async ({ projectDir, config = {} }) => {
  const names = config.styles?.length ? config.styles : ["base"];
  const dir = config.dir ?? "prose";
  /** @type {Rule[]} */
  const rules = [];
  /** @type {Record<string, Voice>} */
  const voice = {};
  /** @type {string[]} */
  const warnings = [];
  /** @param {Style | Rule[]} style */
  const take = (style) => {
    rules.push(...(Array.isArray(style) ? style : style.rules));
    if (!Array.isArray(style) && style.voice)
      for (const [lang, v] of Object.entries(style.voice)) voice[lang] = mergeVoice(voice[lang], v);
  };
  for (const name of names) {
    const builtIn = /** @type {Record<string, Style>} */ (BUILT_IN)[name];
    if (builtIn) {
      take(builtIn);
      continue;
    }
    const file = path.join(projectDir, dir, `${name}.js`);
    if (!existsSync(file)) {
      warnings.push(`style "${name}" is neither built in nor at ${dir}/${name}.js`);
      continue;
    }
    const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
    take(/** @type {Style | Rule[]} */ (mod.default));
  }
  const voiceFile = path.join(projectDir, dir, "voice.js");
  if (existsSync(voiceFile)) {
    const mod = await import(`${pathToFileURL(voiceFile).href}?t=${Date.now()}`);
    for (const [lang, v] of Object.entries(/** @type {Record<string, Voice>} */ (mod.default ?? {}))) voice[lang] = mergeVoice(voice[lang], v);
  }
  if (config.vocab?.reject?.length)
    rules.push({
      id: "vocab/reject",
      extends: "existence",
      level: "error",
      tokens: config.vocab.reject.map(escape),
      message: "Not a word we use: \"%s\".",
    });
  const accept = config.vocab?.accept?.length ? new RegExp(`^(?:${config.vocab.accept.map(escape).join("|")})$`, "iu") : null;
  const levels = config.levels ?? {};
  const out = rules
    .filter((rule) => levels[rule.id] !== "off")
    .map((rule) => {
      const level = /** @type {Level | undefined} */ (levels[rule.id]);
      const next = level ? { ...rule, level, where: rule.where && dropLevels(rule.where) } : rule;
      if (accept && next.tokens) return { ...next, exceptions: [...(next.exceptions ?? []), ...(config.vocab?.accept ?? []).map(escape)] };
      return next;
    });
  return { style: { name: names.join("+"), rules: out, voice }, warnings };
};

/**
 * A project's voice over the base one: scalars replaced, lists appended.
 * @param {Voice | undefined} base
 * @param {Voice} over
 * @returns {Voice}
 */
const mergeVoice = (base, over) => ({
  ...base,
  ...over,
  rules: [...(base?.rules ?? []), ...(over.rules ?? [])],
  avoid: [...(base?.avoid ?? []), ...(over.avoid ?? [])],
  glossary: [...(base?.glossary ?? []), ...(over.glossary ?? [])],
  references: over.references?.length ? over.references : base?.references ?? [],
});

/** @type {(s: string) => string} */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An override applies to every clause of a rule.
 * @param {import("../types.ts").Where | import("../types.ts").Where[]} where
 */
const dropLevels = (where) => (Array.isArray(where) ? where : [where]).map(({ level: _level, ...rest }) => rest);
