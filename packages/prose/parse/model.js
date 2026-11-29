/**
 * A content record read with the place in its file of every prose value: the
 * frontmatter subset a Markdown record uses, a JSON record's strings and
 * string-array items, and the writers a translation stub needs. One walk
 * answers both the value and its raw offset, so a finding points at the text
 * the app reads.
 */

/** @import { FieldSpan } from "../types.ts" */

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * @param {unknown} value
 * @returns {unknown}
 */
export const sanitizeKeys = (value) => {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitizeKeys);
  /** @type {Record<string, unknown>} */
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = sanitizeKeys(entry);
  }
  return clean;
};

/** @type {(s: string) => string} */
const unescapeDoubleQuoted = (s) => s.replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c === "r" ? "\r" : c === '"' ? '"' : c === "\\" ? "\\" : String(c)));

/** @type {(s: string) => string} */
const escapeDoubleQuoted = (s) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r");

/**
 * @param {string} value
 * @returns {unknown}
 */
const parseScalar = (value) => {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) return unescapeDoubleQuoted(value.slice(1, -1));
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1).replace(/''/g, "'");
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null" || value === "") return null;
  if (value.startsWith("[") && value.endsWith("]"))
    try {
      return sanitizeKeys(JSON.parse(value));
    } catch {
      return value
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""));
    }
  if (value.startsWith("{") && value.endsWith("}"))
    try {
      return sanitizeKeys(JSON.parse(value));
    } catch {
      return value;
    }
  if (!Number.isNaN(Number(value))) return Number(value);
  return value;
};

/** @type {(text: string) => number[]} */
const lineStarts = (text) => {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
};

/**
 * @param {string} raw the `[...]` text
 * @param {number} base the offset of `raw[0]`
 * @returns {FieldSpan[]}
 */
const flowItemSpans = (raw, base) => {
  /** @type {FieldSpan[]} */
  const spans = [];
  const inner = raw.slice(1, -1);
  let i = 0;
  let index = 0;
  while (i < inner.length) {
    while (i < inner.length && /[\s,]/.test(inner[i])) i++;
    if (i >= inner.length) break;
    const quote = inner[i];
    if (quote === '"' || quote === "'") {
      let j = i + 1;
      while (j < inner.length && inner[j] !== quote) j += inner[j] === "\\" ? 2 : 1;
      spans.push({ start: base + 1 + i + 1, end: base + 1 + j, kind: "item", index });
      i = j + 1;
    } else {
      let j = i;
      while (j < inner.length && inner[j] !== ",") j++;
      const piece = inner.slice(i, j);
      const lead = piece.length - piece.trimStart().length;
      const trail = piece.length - piece.trimEnd().length;
      if (piece.trim()) spans.push({ start: base + 1 + i + lead, end: base + 1 + j - trail, kind: "item", index });
      i = j;
    }
    index++;
  }
  return spans;
};

/**
 * Parse a frontmatter block, with each top-level value's raw spans.
 * @param {string} yamlString
 * @param {number} [base]
 * @returns {{ data: Record<string, unknown>, spans: Record<string, FieldSpan[]> }}
 */
export const parseYamlSpans = (yamlString, base = 0) => {
  /** @type {Record<string, unknown>} */
  const result = {};
  /** @type {Record<string, FieldSpan[]>} */
  const spans = {};
  const lines = yamlString.split(/\r?\n/);
  const starts = lineStarts(yamlString);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i++;
      continue;
    }
    const colonIndex = trimmed.indexOf(":");
    if (colonIndex === -1) {
      i++;
      continue;
    }
    const key = trimmed.slice(0, colonIndex).trim();
    if (DANGEROUS_KEYS.has(key)) {
      i++;
      continue;
    }
    const value = trimmed.slice(colonIndex + 1).trim();
    const lineStart = base + starts[i];
    const after = line.slice(line.indexOf(":") + 1);
    const valueStart = lineStart + line.indexOf(":") + 1 + (after.length - after.trimStart().length);
    if (value === "|" || value === ">") {
      const fold = value === ">";
      i++;
      /** @type {string[]} */
      const blockLines = [];
      /** @type {FieldSpan[]} */
      const blockSpans = [];
      /** @type {number | null} */
      let blockIndent = null;
      while (i < lines.length) {
        const bLine = lines[i];
        if (bLine.trim() === "") {
          blockLines.push("");
          blockSpans.push({ start: base + starts[i], end: base + starts[i], kind: "block" });
          i++;
          continue;
        }
        const leadingSpaces = bLine.length - bLine.trimStart().length;
        if (blockIndent === null) {
          if (leadingSpaces === 0) break;
          blockIndent = leadingSpaces;
        }
        if (leadingSpaces < blockIndent) break;
        blockLines.push(bLine.slice(blockIndent));
        blockSpans.push({ start: base + starts[i] + blockIndent, end: base + starts[i] + bLine.length, kind: "block" });
        i++;
      }
      while (blockLines.length && blockLines[blockLines.length - 1] === "") {
        blockLines.pop();
        blockSpans.pop();
      }
      result[key] = fold ? blockLines.join(" ") : blockLines.join("\n");
      spans[key] = blockSpans;
      continue;
    }
    result[key] = parseScalar(value);
    if ((value.startsWith('"') && value.endsWith('"') && value.length >= 2) || (value.startsWith("'") && value.endsWith("'") && value.length >= 2))
      spans[key] = [{ start: valueStart + 1, end: valueStart + value.length - 1, kind: "quoted" }];
    else if (value.startsWith("[") && value.endsWith("]")) spans[key] = flowItemSpans(value, valueStart);
    else spans[key] = [{ start: valueStart, end: valueStart + value.length, kind: "plain" }];
    i++;
  }
  return { data: result, spans };
};

/**
 * @param {string} yamlString
 * @returns {Record<string, unknown>}
 */
export const parseYaml = (yamlString) => parseYamlSpans(yamlString).data;

/** @type {(value: string) => boolean} */
const needsQuotes = (value) =>
  value === "" ||
  value === "true" ||
  value === "false" ||
  value === "null" ||
  value === "---" ||
  (!Number.isNaN(Number(value)) && value.trim() !== "") ||
  value.includes(":") ||
  value.includes("#") ||
  value.startsWith(" ") ||
  value.endsWith(" ") ||
  /^[-?!&*@`]/.test(value) ||
  (value.startsWith("{") && value.endsWith("}")) ||
  (value.startsWith("[") && value.endsWith("]")) ||
  (value.startsWith('"') && value.endsWith('"')) ||
  (value.startsWith("'") && value.endsWith("'"));

/**
 * @param {Record<string, unknown>} obj
 * @returns {string}
 */
export const serializeYaml = (obj) => {
  /** @type {string[]} */
  const lines = [];
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    if (value === null) lines.push(`${key}: null`);
    else if (typeof value === "boolean" || typeof value === "number") lines.push(`${key}: ${String(value)}`);
    else if (Array.isArray(value) || typeof value === "object") lines.push(`${key}: ${JSON.stringify(value)}`);
    else if (typeof value === "string" && value.includes("\n")) {
      lines.push(`${key}: |`);
      for (const line of value.split("\n")) lines.push(`  ${line}`);
    } else if (typeof value === "string" && needsQuotes(value)) lines.push(`${key}: "${escapeDoubleQuoted(value)}"`);
    else lines.push(`${key}: ${String(value)}`);
  }
  return lines.join("\n");
};

/** @type {(lines: string[]) => number} */
const closingFence = (lines) => {
  if (lines[0] !== "---") return -1;
  for (let i = 1; i < lines.length; i++) if (lines[i] === "---") return i;
  return -1;
};

/**
 * A Markdown file's frontmatter and body, with each frontmatter value's raw
 * offset and the body's first line after the blank lines it drops.
 * @param {string} content
 * @param {string} [bodyField]
 * @returns {{ data: Record<string, unknown>, spans: Record<string, FieldSpan[]>, bodyStart: number }}
 */
export const parseMarkdownSpans = (content, bodyField = "body") => {
  const lines = content.split(/\r?\n/);
  const starts = lineStarts(content);
  const closeIndex = closingFence(lines);
  if (closeIndex === -1) return { data: { [bodyField]: content }, spans: {}, bodyStart: 0 };
  const yamlContent = lines.slice(1, closeIndex).join("\n");
  let first = closeIndex + 1;
  while (first < lines.length && lines[first] === "") first++;
  const bodyLines = lines.slice(first);
  const { data, spans } = parseYamlSpans(yamlContent, starts[1] ?? 0);
  data[bodyField] = bodyLines.join("\n");
  return { data, spans, bodyStart: first < lines.length ? starts[first] : content.length };
};

/**
 * @param {string} content
 * @param {string} [bodyField]
 * @returns {Record<string, unknown>}
 */
export const parseMarkdownFile = (content, bodyField = "body") => parseMarkdownSpans(content, bodyField).data;

/**
 * A record as a Markdown file: frontmatter, then a blank line, then the body.
 * @param {Record<string, unknown>} data
 * @param {string} [bodyField]
 * @returns {string}
 */
export const serializeToMarkdown = (data, bodyField = "body") => {
  const { [bodyField]: body, ...frontmatter } = data;
  return `---\n${serializeYaml(frontmatter)}\n---\n\n${typeof body === "string" ? body : ""}`;
};

/** @type {Record<string, string>} */
const ESCAPES = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

/**
 * @param {unknown} data
 * @returns {string}
 */
export const serializeJsonRecord = (data) => `${JSON.stringify(data, null, 2)}\n`;

/** @type {(raw: string, at: number) => number} */
const skipSpace = (raw, at) => {
  let i = at;
  while (i < raw.length && /\s/.test(raw[i])) i++;
  return i;
};

/**
 * @param {string} raw
 * @param {number} at
 * @returns {{ text: string, map: number[], next: number }}
 */
const readString = (raw, at) => {
  let text = "";
  /** @type {number[]} */
  const map = [];
  let i = at + 1;
  while (i < raw.length && raw[i] !== '"')
    if (raw[i] === "\\") {
      const code = raw[i + 1];
      map.push(i);
      if (code === "u") {
        text += String.fromCharCode(Number.parseInt(raw.slice(i + 2, i + 6), 16));
        i += 6;
      } else {
        text += ESCAPES[code] ?? code;
        i += 2;
      }
    } else {
      text += raw[i];
      map.push(i);
      i++;
    }
  map.push(i);
  return { text, map, next: i + 1 };
};

/** @type {(raw: string, at: number) => number} */
const skipValue = (raw, at) => {
  if (raw[at] === '"') return readString(raw, at).next;
  if (raw[at] !== "{" && raw[at] !== "[") {
    let i = at;
    while (i < raw.length && !/[\s,}\]]/.test(raw[i])) i++;
    return i;
  }
  let depth = 0;
  let i = at;
  while (i < raw.length) {
    if (raw[i] === '"') {
      i = readString(raw, i).next;
      continue;
    }
    if (raw[i] === "{" || raw[i] === "[") depth++;
    if (raw[i] === "}" || raw[i] === "]") depth--;
    i++;
    if (depth === 0) return i;
  }
  return i;
};

/**
 * A JSON record, with each top-level string value's and string-array item's
 * place in the file.
 * @param {string} raw
 * @returns {{ data: Record<string, unknown>, spans: Record<string, FieldSpan[]> }}
 */
export const parseJsonSpans = (raw) => {
  const data = /** @type {Record<string, unknown>} */ (sanitizeKeys(JSON.parse(raw)));
  /** @type {Record<string, FieldSpan[]>} */
  const spans = {};
  let i = skipSpace(raw, 0);
  if (raw[i] !== "{") return { data, spans };
  i = skipSpace(raw, i + 1);
  while (i < raw.length && raw[i] !== "}") {
    const key = readString(raw, i);
    i = skipSpace(raw, skipSpace(raw, key.next) + 1);
    if (raw[i] === '"') {
      const value = readString(raw, i);
      spans[key.text] = [{ start: i + 1, end: value.next - 1, kind: "quoted", text: value.text, map: value.map }];
      i = value.next;
    } else if (raw[i] === "[") {
      /** @type {FieldSpan[]} */
      const items = [];
      let index = 0;
      i = skipSpace(raw, i + 1);
      while (i < raw.length && raw[i] !== "]") {
        if (raw[i] === '"') {
          const item = readString(raw, i);
          items.push({ start: i + 1, end: item.next - 1, kind: "item", index, text: item.text, map: item.map });
          i = item.next;
        } else i = skipValue(raw, i);
        index++;
        i = skipSpace(raw, i);
        if (raw[i] === ",") i = skipSpace(raw, i + 1);
      }
      spans[key.text] = items;
      i++;
    } else i = skipValue(raw, i);
    i = skipSpace(raw, i);
    if (raw[i] === ",") i = skipSpace(raw, i + 1);
  }
  return { data, spans };
};
