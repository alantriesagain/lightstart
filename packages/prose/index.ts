/**
 * @file @lightstart/prose: a prose linter for content. The engine lints a run
 * of text against a style; the extractors turn content files and locale copy
 * into text with offsets; the project walk, the corpus rules, the stats, the
 * score and the guide are what `light prose` prints.
 */

export { compile, levelFor, lint } from "./engine.js";
export { isLabel, paragraphs, sentences, wordCount, words } from "./tokenizer.js";
export { lintRecordData } from "./project.js";
export type { Finding, Hit, Level, ProseConfig, Rule, RuleType, Segment, Style, Voice, Where } from "./types.ts";
