/**
 * @file Generates native/tui/width-data.ts from the Unicode Character
 * Database. Run from the repository root with no arguments to fetch the
 * latest files from unicode.org, or pass EastAsianWidth.txt, emoji-data.txt
 * and extracted/DerivedGeneralCategory.txt in that order.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "native", "tui", "width-data.ts");

const WIDE = 1;
const AMBIGUOUS = 2;
const ZERO = 4;
const EMOJI = 8;
const EMOJI_PRESENTATION = 16;
const BLOCK_SHIFT = 6;
const BLOCK_SIZE = 1 << BLOCK_SHIFT;
const MAX_CP = 0x110000;

/** @param {string} path @returns {Promise<string>} */
const read = async (path) => {
  if (path.startsWith("http")) {
    const res = await fetch(path);
    if (!res.ok) throw new Error("fetch " + path + " failed: " + String(res.status));
    return res.text();
  }
  return readFileSync(path, "utf8");
};

/** @typedef {{ start: number, end: number, value: string }} Entry */

/** @param {string} text @param {boolean} property @returns {Entry[]} */
const parse = (text, property) => {
  /** @type {Entry[]} */
  const out = [];
  for (const raw of text.split("\n")) {
    const line = raw.split("#")[0].trim();
    if (line.length === 0) continue;
    const parts = line.split(";");
    if (parts.length < 2) continue;
    const range = parts[0].trim();
    const value = parts[1].trim();
    const dots = range.indexOf("..");
    const start = parseInt(dots < 0 ? range : range.slice(0, dots), 16);
    const end = dots < 0 ? start : parseInt(range.slice(dots + 2), 16);
    out.push({ start, end, value });
  }
  if (!property && out.length === 0) throw new Error("no entries");
  return out;
};

/** @param {number[]} ranges @returns {string} */
const pairs = (ranges) => {
  const lines = [];
  for (let i = 0; i < ranges.length; i += 16) {
    const chunk = ranges.slice(i, i + 16).map((n) => "0x" + n.toString(16));
    lines.push("  " + chunk.join(", ") + ",");
  }
  return lines.join("\n");
};

/**
 * @param {number[]} values
 * @param {number} size
 */
const chunks = (values, size) => {
  const lines = [];
  for (let i = 0; i < values.length; i += size) {
    lines.push("  " + values.slice(i, i + size).join(", ") + ",");
  }
  return lines.join("\n");
};

/** @param {Int8Array} flags @param {number} bit */
const rangesOf = (flags, bit) => {
  /** @type {number[]} */
  const out = [];
  let start = -1;
  for (let cp = 0; cp <= MAX_CP; cp++) {
    const inside = cp < MAX_CP && (flags[cp] & bit) !== 0;
    if (inside) {
      if (start < 0) start = cp;
    } else if (start >= 0) {
      out.push(start, cp - 1);
      start = -1;
    }
  }
  return out;
};

const main = async () => {
  const args = process.argv.slice(2);
  const base = "https://www.unicode.org/Public/UCD/latest/ucd/";
  const eawText = await read(args[0] ?? base + "EastAsianWidth.txt");
  const emojiText = await read(args[1] ?? base + "emoji/emoji-data.txt");
  const gcText = await read(args[2] ?? base + "extracted/DerivedGeneralCategory.txt");

  const versionMatch = /EastAsianWidth-([0-9.]+)\.txt/.exec(eawText);
  if (versionMatch === null) throw new Error("cannot read the Unicode version");
  const version = versionMatch[1];

  /** @type {Int8Array} */
  const flags = new Int8Array(MAX_CP);
  for (const e of parse(eawText, false)) {
    const bit = e.value === "W" || e.value === "F" ? WIDE : e.value === "A" ? AMBIGUOUS : 0;
    if (bit === 0) continue;
    for (let cp = e.start; cp <= e.end; cp++) flags[cp] |= bit;
  }
  for (const e of parse(gcText, false)) {
    if (e.value !== "Mn" && e.value !== "Me" && e.value !== "Cf") continue;
    if (e.start === 0xad) continue;
    for (let cp = e.start; cp <= e.end; cp++) flags[cp] |= ZERO;
  }
  for (const e of parse(emojiText, true)) {
    let bit = 0;
    if (e.value === "Emoji") bit = EMOJI;
    else if (e.value === "Emoji_Presentation") bit = EMOJI | EMOJI_PRESENTATION | WIDE;
    else if (e.value === "Emoji_Modifier") bit = ZERO;
    if (bit === 0) continue;
    for (let cp = e.start; cp <= e.end; cp++) flags[cp] |= bit;
  }

  /** @type {number[][]} */
  const blocks = [];
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {number[]} */
  const index = [];
  for (let b = 0; b < 0x10000 / BLOCK_SIZE; b++) {
    const values = [];
    for (let i = 0; i < BLOCK_SIZE; i++) values.push(flags[b * BLOCK_SIZE + i]);
    const key = values.join(",");
    let at = seen.get(key);
    if (at === undefined) {
      at = blocks.length;
      seen.set(key, at);
      blocks.push(values);
    }
    index.push(at);
  }
  const flat = [];
  for (const block of blocks) for (const v of block) flat.push(v);

  /** @type {number[]} */
  const astral = [];
  for (let cp = 0x10000; cp < MAX_CP; cp++) {
    const f = flags[cp];
    if (f === 0) continue;
    const n = astral.length;
    if (n > 0 && cp === astral[n - 2] + 1 && f === astral[n - 1]) astral[n - 2] = cp;
    else astral.push(cp, cp, f);
  }

  const wide = rangesOf(flags, WIDE);
  const zero = rangesOf(flags, ZERO);

  const source = `/**
 * @lightstart/light/native/tui/width-data: the Unicode ${version} width
 * tables. Generated by \`packages/light/scripts/width.js\` from
 * EastAsianWidth.txt, emoji/emoji-data.txt and
 * extracted/DerivedGeneralCategory.txt; do not edit by hand.
 *
 * Regenerate with \`node packages/light/scripts/width.js\` at the repository
 * root, or pass the three files in that order. The first table is a
 * two-level lookup for the BMP, one ${BLOCK_SIZE}-codepoint block per
 * distinct flag pattern; the second holds the astral ranges as start, end
 * and flags triples, sorted for a binary search.
 */

export const UNICODE_VERSION = "${version}";
export const FLAG_WIDE = ${WIDE};
export const FLAG_AMBIGUOUS = ${AMBIGUOUS};
export const FLAG_ZERO = ${ZERO};
export const FLAG_EMOJI = ${EMOJI};
export const FLAG_EMOJI_PRESENTATION = ${EMOJI_PRESENTATION};
export const BLOCK_SHIFT = ${BLOCK_SHIFT};

/** ${index.length} block numbers, one per ${BLOCK_SIZE} BMP code points. */
export const BMP_INDEX: number[] = [
${chunks(index, 16)}
];

/** ${blocks.length} distinct BMP blocks, ${BLOCK_SIZE} flags each. */
export const BMP_BLOCKS: number[] = [
${chunks(flat, 16)}
];

/** ${astral.length / 3} astral ranges as start, end, flags triples. */
export const ASTRAL: number[] = [
${chunks(astral, 9)}
];

/** The code points two cells wide by default, as range pairs. */
export const WIDE: number[] = [
${pairs(wide)}
];

/** The code points no cells wide, as range pairs. */
export const ZERO: number[] = [
${pairs(zero)}
];
`;

  writeFileSync(outPath, source);
  console.log("wrote " + outPath + " for Unicode " + version + " (" + String(blocks.length) + " BMP blocks, " + String(astral.length / 3) + " astral ranges)");
};

await main();
