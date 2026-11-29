/**
 * @lightstart/prose: the rule model (Vale's fields plus a `where` clause), the
 * text segments the extractors produce, and what a lint answers.
 */

export type Level = "suggestion" | "warning" | "error";

/** What a rule applies to. Several entries on one rule give it several levels. */
export interface Where {
  models?: string[];
  fields?: string[];
  lang?: string;
  /** `label` runs only on strings under four words, `sentence` only on longer ones; absent runs on both. */
  scope?: "label" | "sentence";
  level?: Level;
}

export type RuleType =
  | "existence"
  | "substitution"
  | "repetition"
  | "length"
  | "template"
  | "specificity"
  | "repetition-across"
  | "untranslated";

export interface Rule {
  id: string;
  extends: RuleType;
  message: string;
  level?: Level;
  description?: string;
  where?: Where | Where[];
  tokens?: string[];
  swap?: Record<string, string>;
  ignorecase?: boolean;
  nonword?: boolean;
  exceptions?: string[];
  min?: number;
  max?: number;
  /** For `length`: `sentence` measures each sentence, otherwise the whole field. */
  unit?: "sentence" | "field";
  /** For `template`: the whole field matches one of these (a summary read back from the record's fields). */
  patterns?: string[];
  /** For `template`: the field the record must carry, else it is a stub. */
  requires?: string[];
  /** For the corpus rules: records whose own field holds one of these values are not checked, nor their translation files. */
  skip?: Record<string, string[]>;
  /** For `repetition-across`: phrase families counted together, and phrases never counted. */
  families?: string[];
  exempt?: string[];
  share?: number;
  scale?: Record<string, number>;
  examples?: { flag?: string[]; pass?: string[] };
}

/** How a language sounds here: the part of the style that is judgement rather than regex. */
export interface Voice {
  person?: string;
  register?: string;
  rules?: string[];
  avoid?: string[];
  glossary?: string[];
  references?: string[];
}

export interface Style {
  name: string;
  rules: Rule[];
  voice?: Record<string, Voice>;
}

/** One record's translation state for a locale. */
export interface QueueRow {
  model: string;
  slug: string;
  file: string;
  target: string;
  status: "missing" | "stale" | "stub" | "translated";
  sourceUpdatedAt: string;
  fields: string[];
}

export type SegmentKind = "plain" | "quoted" | "block" | "item" | "body" | "literal";

/** One run of text a lint sees, with the way back to the file it came from. */
/**
 * Where a value sits in a content file, as its parser reports it: a front
 * matter value's raw range, or a JSON string's, which also carries its decoded
 * `text` and the raw offset of each character (`map`).
 */
export interface FieldSpan {
  start: number;
  end: number;
  kind: string;
  index?: number;
  text?: string;
  map?: number[];
}

export interface Segment {
  file: string;
  model: string;
  slug: string;
  field: string;
  lang: string;
  kind: SegmentKind;
  text: string;
  /** Raw offset of `text[0]`, or the per-character map when the text was assembled. */
  start: number;
  map?: number[];
  index?: number;
}

export interface Finding {
  ruleId: string;
  level: Level;
  message: string;
  file: string;
  offset: number;
  end: number;
  line?: number;
  col?: number;
  match?: string;
  model?: string;
  slug?: string;
  field?: string;
  lang?: string;
}

/** A finding in segment coordinates, before it is mapped back to a file. */
export interface Hit {
  ruleId: string;
  level: Level;
  message: string;
  start: number;
  end: number;
  match: string;
}

export interface RecordReport {
  model: string;
  slug: string;
  lang: string;
  file: string;
  fields: Record<string, string>;
  findings: Finding[];
  words: number;
  score: number;
  terms: { findings: number; template: number; length: number; specificity: number };
  note: string;
}

export interface LengthBand {
  min?: number;
  max?: number;
}

export interface ProseConfig {
  styles?: string[];
  dir?: string;
  vocab?: { accept?: string[]; reject?: string[] };
  fields?: Record<string, string[]>;
  /** Markdown documents (paths, or globs under a directory) linted with the base style. */
  docs?: string[];
  levels?: Record<string, Level | "off">;
  pending?: string[];
  hero?: string;
  spelling?: string;
  length?: Record<string, LengthBand>;
}

export interface Token {
  text: string;
  start: number;
  end: number;
}

