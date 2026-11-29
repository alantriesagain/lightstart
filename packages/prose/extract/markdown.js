/**
 * A markdown body as the words a reader sees, with the way back to the raw
 * text: `map[i]` is the raw offset of `text[i]`. Headings, list markers,
 * blockquote bars, emphasis, code ticks, link targets and tags are dropped;
 * the words inside them stay. `withoutCode` blanks fenced blocks and code
 * spans first, for a document whose code is identifiers and commands rather
 * than prose.
 */

const DROP = [
  /^ {0,3}#{1,6}[ \t]+/gm,
  /^ {0,3}(?:[-*+]|\d+[.)])[ \t]+/gm,
  /^ {0,3}>[ \t]?/gm,
  /!?\[/g,
  /\]\([^)]*\)/g,
  /\]/g,
  /`+/g,
  /(?<![\p{L}\p{N}])[*_]{1,3}(?=\S)/gu,
  /(?<=\S)[*_]{1,3}(?![\p{L}\p{N}])/gu,
  /<[^>\n]+>/g,
];

/**
 * @param {string} body
 * @param {number} [base] the raw offset of `body[0]`
 * @returns {{ text: string, map: number[] }}
 */
export const plainText = (body, base = 0) => {
  const dropped = new Uint8Array(body.length);
  for (const re of DROP)
    for (const m of body.matchAll(re))
      for (let i = m.index; i < m.index + m[0].length; i++) dropped[i] = 1;
  let text = "";
  /** @type {number[]} */
  const map = [];
  for (let i = 0; i < body.length; i++) {
    if (dropped[i]) continue;
    text += body[i];
    map.push(base + i);
  }
  return { text, map };
};

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const SPAN = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g;

/** @type {(text: string) => string} */
const blank = (text) => text.replace(/[^\n]/g, " ");

/**
 * A markdown document with its fenced code blocks (fence lines included) and
 * its inline code spans replaced by spaces, the length and the line breaks
 * kept, so offsets still point into the file.
 * @param {string} body
 * @returns {string}
 */
export const withoutCode = (body) => {
  /** @type {string | null} */
  let fence = null;
  const lines = body.split("\n").map((line) => {
    const open = FENCE.exec(line);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.slice(open[0].length).trim()) fence = null;
      return blank(line);
    }
    if (open) {
      fence = open[1];
      return blank(line);
    }
    return line;
  });
  return lines.join("\n").replace(SPAN, blank);
};
