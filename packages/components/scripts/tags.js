/**
 * @file Write `tags.json`: every component tag and the module, stylesheet,
 * base and tags its source names, read from the files beside it. The tags a
 * component writes include those of the helper modules it imports (the form's
 * table of controls), so a page that defines the component defines them too.
 * A helper module marked `@tags-on-demand` instead gives the component a
 * `loads` list: tags it can define later, when it is about to draw them.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(PKG, "tags.json");
const LOADERS = join(PKG, "loaders.js");
const STYLING = join(PKG, "STYLING.md");
const COMPONENT = /export default defineComponent\s*\(/;
const TAG = /tag:\s*"([^"]+)"/;
const EXTENDS = /\bextends:\s*"([^"]+)"/;
const STYLE = /\bstyle:\s*true\b/;
const WRITTEN = /<\s*(lc-[a-z0-9-]+)/g;
const IMPORTED = /(?:\bfrom\s+|^\s*import\s+)"(\.{1,2}\/[^"]+\.js)"/gm;
const ON_DEMAND = /@tags-on-demand\b/;

/** @param {string} source */
const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Read the description a source's last doc comment carries above its tags. @param {string} sourceCode */
const extractDescription = (sourceCode) => {
  const matches = sourceCode.match(/\/\*\*([\s\S]*?)\*\//g);
  if (!matches || matches.length === 0) return "";

  const lastComment = matches[matches.length - 1];
  const docstring = lastComment.replace(/^\/\*\*/, "").replace(/\*\/$/, "");

  const lines = docstring.split("\n");
  const descLines = [];

  for (const line of lines) {
    const cleaned = line.replace(/^\s*\*\s?/, "").trim();

    if (cleaned.startsWith("@")) break;

    if (descLines.length === 0 && !cleaned) continue;

    descLines.push(cleaned);
  }

  return descLines.join("\n").trim();
};

/** Read every `@part` the source's last doc comment declares. @param {string} sourceCode */
const extractParts = (sourceCode) => {
  const matches = sourceCode.match(/\/\*\*([\s\S]*?)\*\//g);
  if (!matches || matches.length === 0) return [];

  const lastComment = matches[matches.length - 1];
  const docstring = lastComment.replace(/^\/\*\*/, "").replace(/\*\/$/, "");
  const parts = [];
  const partRegex = /@part\s+(\S+)\s+-\s+(.+?)(?=\n\s*[@*]|$)/gm;
  let match;

  while ((match = partRegex.exec(docstring)) !== null)
    parts.push({
      name: match[1].trim(),
      description: match[2].trim(),
    });

  return parts;
};

/** Read every `@slot` the source's last doc comment declares. @param {string} sourceCode */
const extractSlots = (sourceCode) => {
  const matches = sourceCode.match(/\/\*\*([\s\S]*?)\*\//g);
  if (!matches || matches.length === 0) return [];

  const lastComment = matches[matches.length - 1];
  const docstring = lastComment.replace(/^\/\*\*/, "").replace(/\*\/$/, "");
  const slots = [];
  const slotRegex = /@slot\s+([^\s-]*)\s*-?\s*(.*)$/gm;
  let match;

  while ((match = slotRegex.exec(docstring)) !== null) {
    const name = match[1].trim();
    const description = match[2].trim();

    slots.push({
      name: name || "default",
      description: description || "Default slot",
    });
  }

  return slots;
};

/**
 * The index just past the `}` closing the `${` at `start`, skipping braces
 * inside nested quotes.
 * @param {string} text
 * @param {number} start
 * @returns {number}
 */
const interpolationEnd = (text, start) => {
  let depth = 1;
  let j = start + 2;
  let quote = "";
  while (j < text.length && depth > 0) {
    const c = text[j];
    if (quote !== "") {
      if (c === "\\") j += 1;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    j += 1;
  }
  return j;
};

/**
 * Read a quoted or template literal from `start` (just after its opening
 * quote), replacing each `${...}` interpolation with a sentinel so a name
 * built from one is left out while static names beside it stay.
 * @param {string} text
 * @param {number} start
 * @param {string} quote
 * @returns {{ value: string, end: number }}
 */
const readLiteral = (text, start, quote) => {
  let i = start;
  let value = "";
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      value += text.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "$" && text[i + 1] === "{") {
      value += "\u0000";
      i = interpolationEnd(text, i);
      continue;
    }
    if (ch === quote) return { value, end: i + 1 };
    value += ch;
    i += 1;
  }
  return { value, end: i };
};

/** @param {string} value @returns {string[]} */
const staticPartNames = (value) =>
  value
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token !== "" && !token.includes("\u0000"));

/**
 * Read every static `part="..."` name a module's template writes. Names built
 * from `${...}` interpolation are skipped; static names beside them remain.
 * @param {string} sourceCode
 * @returns {string[]}
 */
const extractTemplateParts = (sourceCode) => {
  const source = stripComments(sourceCode);
  const names = [];
  const seen = new Set();
  const attribute = /\bpart\s*=/g;
  let match;
  while ((match = attribute.exec(source)) !== null) {
    const at = match.index;
    if (source[at - 1] === "[") continue;
    let i = at + match[0].length;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    let staticValue = "";
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`")
      staticValue = readLiteral(source, i + 1, ch).value;
     else if (ch === "$" && source[i + 1] === "{") {
      const j = interpolationEnd(source, i);
      const expression = source.slice(i + 2, j - 1).trim();
      if (expression.startsWith("`") && expression.endsWith("`"))
        staticValue = readLiteral(expression, 1, "`").value;
      else if (
        (expression.startsWith('"') && expression.endsWith('"')) ||
        (expression.startsWith("'") && expression.endsWith("'"))
      )
        staticValue = readLiteral(expression, 1, expression[0]).value;
    }
    for (const name of staticPartNames(staticValue))
      if (!seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
  }
  return names;
};

/**
 * Merge the doc comment's parts with the names the template writes. A doc part
 * written short (`header` for `lc-card-header`) takes the template's name, the
 * one a selector matches; a name only in the template gets an empty description.
 * @param {string} sourceCode
 * @param {string} tag
 * @returns {{ name: string, description: string }[]}
 */
const extractAllParts = (sourceCode, tag) => {
  const written = extractTemplateParts(sourceCode);
  const parts = extractParts(sourceCode).map((part) =>
    !written.includes(part.name) && written.includes(`${tag}-${part.name}`) ? { ...part, name: `${tag}-${part.name}` } : part,
  );
  const seen = new Set(parts.map((part) => part.name));
  for (const name of written)
    if (!seen.has(name)) {
      seen.add(name);
      parts.push({ name, description: "" });
    }
  return parts;
};

/**
 * The class a stylesheet scopes on, from `:where(.lc-x, lc-x)`, or null.
 * @param {string | null} css
 * @returns {string | null}
 */
const extractClass = (css) => {
  if (css === null) return null;
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of clean.matchAll(/:where\(([^)]*)\)/g)) {
    const found = /(?:^|[\s,>+~])\.([a-z0-9-]+)/.exec(match[1]);
    if (found !== null) return found[1];
  }
  return null;
};

/**
 * Every `--lc-*` custom property a stylesheet reads with `var(...)`, sorted,
 * with the text after its first top-level comma trimmed, or null.
 * @param {string | null} css
 * @returns {{ name: string, fallback: string | null }[]}
 */
const extractCssProperties = (css) => {
  if (css === null) return [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  /** @type {Map<string, string | null>} */
  const found = new Map();
  const varOpen = /\bvar\(/g;
  let match;
  while ((match = varOpen.exec(clean)) !== null) {
    let i = match.index + match[0].length;
    while (i < clean.length && /\s/.test(clean[i])) i += 1;
    const name = /^--[a-zA-Z0-9_-]+/.exec(clean.slice(i))?.[0];
    if (name === undefined || !name.startsWith("--lc-")) continue;
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let comma = -1;
    let close = -1;
    let quote = "";
    for (let j = open; j < clean.length; j += 1) {
      const c = clean[j];
      if (quote !== "") {
        if (c === "\\") j += 1;
        else if (c === quote) quote = "";
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === "(") depth += 1;
      else if (c === ")") {
        depth -= 1;
        if (depth === 0) {
          close = j;
          break;
        }
      } else if (c === "," && depth === 1 && comma < 0) comma = j;
    }
    if (close < 0 || found.has(name)) continue;
    const raw = comma < 0 ? "" : clean.slice(comma + 1, close).trim();
    found.set(name, raw === "" ? null : raw);
  }
  return [...found.entries()]
    .map(([name, fallback]) => ({ name, fallback }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * Whether the module's first comment carries `@tags-on-demand`: what it writes
 * is defined only when a component is about to draw it.
 * @param {string} text
 */
const marksOnDemand = (text) => {
  const first = text.match(/^\s*\/\*\*?([\s\S]*?)\*\//);
  return first !== null && ON_DEMAND.test(first[1]);
};

/**
 * The tags `file` writes eagerly and the ones it writes on demand, with those
 * of the helper modules it imports statically, followed through each; a
 * component's module is left out, its tags are its own. A helper module marked
 * `@tags-on-demand`, and everything below it, contributes to `loads`.
 * @param {string} file
 * @param {boolean} [onDemand]
 * @param {Set<string>} [stack]
 * @returns {{ uses: Set<string>, loads: Set<string> }}
 */
const writtenTags = (file, onDemand = false, stack = new Set()) => {
  const found = { uses: new Set(), loads: new Set() };
  if (stack.has(file)) return found;
  stack.add(file);
  const text = readFileSync(file, "utf8");
  const source = stripComments(text);
  const lazy = onDemand || marksOnDemand(text);
  for (const match of source.matchAll(WRITTEN))
    (lazy ? found.loads : found.uses).add(match[1]);
  for (const match of source.matchAll(IMPORTED)) {
    const target = join(dirname(file), match[1]);
    if (!existsSync(target) || COMPONENT.test(stripComments(readFileSync(target, "utf8")))) continue;
    const below = writtenTags(target, lazy, stack);
    for (const tag of below.uses) found.uses.add(tag);
    for (const tag of below.loads) found.loads.add(tag);
  }
  stack.delete(file);
  return found;
};

/** @param {string} dir @returns {string[]} */
const modules = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "scripts") return [];
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return modules(file);
    return entry.name.endsWith(".js") && !entry.name.endsWith(".demo.js") && !entry.name.endsWith(".test.js") ? [file] : [];
  });

/**
 * The components the sources declare, keyed by tag, in tag order.
 * @returns {Record<string, { module: string, style: string | null, extends: string | null, uses: string[], loads: string[], doc: { description: string, parts: { name: string, description: string }[], slots: { name: string, description: string }[], class: string | null, cssProperties: string[] } }>}
 */
export const buildTags = () => {
  /** @type {Record<string, { module: string, style: string | null, extends: string | null, uses: string[], loads: string[], doc: { description: string, parts: { name: string, description: string }[], slots: { name: string, description: string }[], class: string | null, cssProperties: string[] } }>} */
  const tags = {};
  for (const file of modules(PKG).sort()) {
    const text = readFileSync(file, "utf8");
    const source = stripComments(text);
    const at = source.search(COMPONENT);
    if (at < 0) continue;
    const block = source.slice(at);
    const tag = block.match(TAG)?.[1];
    if (tag === undefined) continue;
    const style = file.replace(/\.js$/, ".css");
    const hasStyle = STYLE.test(block) && existsSync(style);
    const css = hasStyle ? readFileSync(style, "utf8") : null;
    const found = writtenTags(file);
    found.uses.delete(tag);
    found.loads.delete(tag);
    for (const used of found.uses) found.loads.delete(used);
    tags[tag] = {
      module: relative(PKG, file).split(sep).join("/"),
      style: hasStyle ? relative(PKG, style).split(sep).join("/") : null,
      extends: block.match(EXTENDS)?.[1] ?? null,
      uses: [...found.uses].sort(),
      loads: [...found.loads].sort(),
      doc: {
        description: extractDescription(text),
        parts: extractAllParts(text, tag),
        slots: extractSlots(text),
        class: extractClass(css),
        cssProperties: extractCssProperties(css).map((property) => property.name),
      },
    };
  }
  return Object.fromEntries(Object.entries(tags).sort(([a], [b]) => a.localeCompare(b)));
};

/**
 * The generated loader table: each tag to static imports of its module and, when
 * one sits beside it, its demo, so a bundler splits every one into a chunk.
 * @param {ReturnType<typeof buildTags>} tags
 */
export const buildLoaders = (tags = buildTags()) => {
  const entries = Object.entries(tags).map(([tag, entry]) => {
    const demo = entry.module.replace(/\.js$/, ".demo.js");
    const demoImport = existsSync(join(PKG, demo)) ? `, demo: () => import("./${demo}")` : "";
    return `  ${JSON.stringify(tag)}: { module: () => import("./${entry.module}")${demoImport} },`;
  });
  return [
    "/**",
    " * @file Generated by scripts/tags.js; do not edit. Each tag to a static import",
    " * of its module, and of the demo beside it when there is one.",
    " */",
    "export default {",
    ...entries,
    "};",
    "",
  ].join("\n");
};

/**
 * The styling guide: a short intro and one compact section per tag, from the
 * same data as `tags.json` plus each variable's fallback, which `tags.json`
 * leaves out because the showcase bundles it into its page.
 * @param {ReturnType<typeof buildTags>} tags
 */
export const buildStyling = (tags = buildTags()) => {
  const cell = (/** @type {string} */ value) =>
    value.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
  const code = (/** @type {string} */ value) => `\`${cell(value)}\``;
  const lines = [
    "# Styling components",
    "",
    "Restyle a component in this order: first the theme's tokens, then the theme's `lc` block for one component everywhere, and only then the app's own CSS on the component's class, parts and `--lc-*` variables for one screen or one instance. Component stylesheets sit in the `light-components` cascade layer after the theme's `light` layer, so an app's unlayered rule wins whatever its specificity. Never replace a component to change its look.",
    "",
  ];
  for (const [tag, entry] of Object.entries(tags)) {
    const { doc } = entry;
    lines.push(`### ${tag}`, "");
    lines.push(doc.class === null ? "Class: none" : `Class: ${code(doc.class)}`, "");
    if (doc.parts.length > 0) {
      lines.push("Parts:", "", "| Part | Description |", "|---|---|");
      for (const part of doc.parts)
        lines.push(`| ${code(part.name)} | ${part.description === "" ? "—" : cell(part.description)} |`);
      lines.push("");
    }
    const properties = entry.style === null ? [] : extractCssProperties(readFileSync(join(PKG, entry.style), "utf8"));
    if (properties.length > 0) {
      lines.push("Variables:", "", "| Variable | Fallback |", "|---|---|");
      for (const property of properties)
        lines.push(`| ${code(property.name)} | ${property.fallback === null ? "—" : code(property.fallback)} |`);
      lines.push("");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tags = buildTags();
  writeFileSync(OUTPUT, `${JSON.stringify(tags, null, 2)}\n`);
  writeFileSync(LOADERS, buildLoaders(tags));
  writeFileSync(STYLING, buildStyling(tags));
}
