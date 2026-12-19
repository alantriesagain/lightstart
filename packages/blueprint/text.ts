/**
 * @file Text measurement for boards: glyph advances of Arial (Liberation Sans in Chromium on Linux,
 * Helvetica and Arial elsewhere) at regular and semibold weight, a margin for the system fonts a
 * reader may have instead, and wrapping to a width. Pure.
 */

/** The font stack every board draws with; widths are measured for its Arial-metric members. */
export const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, \"Liberation Sans\", sans-serif";

/** The monospace stack for technology and field types. */
export const MONO_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Consolas, \"Liberation Mono\", monospace";

const CHARS = "0123456789 !\"#$%&'()*+,-./:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~ ¡¢£¤¥¦§¨©ª«¬­®¯°±²³´µ¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ—–→←↔…“”‘’•≤≥≠✓";
const REGULAR = "fgfgfgfgfgfgfgfgfgfg7q7q9vfgfgopij5b9999atg87q997q7q7q7qg8g8g8fgs7ijijk2k2ijgzlmk27qdwijfgn5k2lmijlmk2ijgzk2ijq8ijijgz7q7q7qd1fg99fgfgdwfgfg7qfgfg6666dw66n5fgfgfgfg99dw7qfgdwk2dwdwdw9a789ag87q99fgfgfgfg78fg99khaafgg800khfcb4f9999999g0ex999999a5fgn6n6n6gzijijijijijijrsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopdwfgfgfgfg7q7q7q7qfgfgfgfgfgfgfgf9gzfgfgfgfgdwfgdwrsfgrsrsrsrs999966669qf9f9f9nc";
const BOLD = "fgfgfgfgfgfgfgfgfgfg7q99d6fgfgopk26m9999atg87q997q7q9999g8g8g8gzr3k2k2k2k2ijgzlmk27qfgk2gzn5k2lmijlmk2ijgzk2ijq8ijijgz997q99g8fg99fggzfggzfg99gzgz7q7qfg7qopgzgzgzgzatfg99gzfglmfgfgdwat7satg87q99fgfgfgfg7sfg99khaafgg800khfcb4f9999999g0fg999999a5fgn6n6n6gzk2k2k2k2k2k2rsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopfgfgfgfgfg7q7q7q7qgzgzgzgzgzgzgzf9gzgzgzgzgzfggzfgrsfgrsrsrsrsdwdw7q7q9qf9f9f9nc";

/** How much wider than Arial a reader's system font may set the same text. */
const MARGIN = 1.06;

/** A monospace glyph's advance in em, the widest of the common stacks. */
const MONO_ADVANCE = 0.61;

const table = (encoded: string): Map<string, number> => {
  const widths = new Map<string, number>();
  const glyphs = [...CHARS];
  glyphs.forEach((glyph, index) => widths.set(glyph, parseInt(encoded.slice(index * 2, index * 2 + 2), 36) / 1000));
  return widths;
};

const WIDTHS = { regular: table(REGULAR), bold: table(BOLD) };

/** How a run of text is set. */
export type TextStyle = { size: number; weight?: "regular" | "bold"; mono?: boolean };

/**
 * The width a line of text takes, in pixels, with the margin for other system fonts.
 *
 * @param text The line.
 * @param style Its size, weight and whether it is monospace.
 * @returns The width.
 */
export const measure = (text: string, style: TextStyle): number => {
  if (style.mono) return [...text].length * MONO_ADVANCE * style.size;
  const widths = style.weight === "bold" ? WIDTHS.bold : WIDTHS.regular;
  const fallback = widths.get("n") ?? 0.556;
  let em = 0;
  for (const glyph of text) {
    const code = glyph.codePointAt(0) ?? 0;
    em += widths.get(glyph) ?? (code >= 0x2e80 ? 1 : fallback * 1.1);
  }
  return em * style.size * MARGIN;
};

/**
 * Break text into lines no wider than `width`, at spaces, cutting a word only when it alone is
 * wider; past `maxLines` the last line ends in an ellipsis.
 *
 * @param text The text.
 * @param width The widest a line may be.
 * @param style How it is set.
 * @param maxLines The most lines to answer.
 * @returns The lines.
 */
export const wrap = (text: string, width: number, style: TextStyle, maxLines = Infinity): string[] => {
  const lines: string[] = [];
  let line = "";
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  for (let index = 0; index < words.length; index++) {
    let word = words[index]!;
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate, style) <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    while (measure(word, style) > width) {
      let cut = word.length - 1;
      while (cut > 1 && measure(word.slice(0, cut), style) > width) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = ellipsize(`${kept[maxLines - 1]} ${lines[maxLines]}`, width, style);
  return kept;
};

/**
 * Shorten a line to `width` with a trailing ellipsis, or answer it whole when it fits.
 *
 * @param text The line.
 * @param width The widest it may be.
 * @param style How it is set.
 * @returns The line, shortened when needed.
 */
export const ellipsize = (text: string, width: number, style: TextStyle): string => {
  if (measure(text, style) <= width) return text;
  let end = text.length;
  while (end > 0 && measure(`${text.slice(0, end).trimEnd()}…`, style) > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
};
