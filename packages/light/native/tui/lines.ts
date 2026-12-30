/**
 * @lightstart/light/native/tui/lines: styled lines, the unit a windowed list
 * draws. A `Run` is a piece of a line in one style ("" colors inherit;
 * `inverse` draws it with its colors swapped, a selection; `live` names what
 * moves on its own, "spinner" drawn as the spinner's frame of the moment;
 * `href` names the link target the run draws, "" for none, copied by
 * `restyle` and read by `hrefAt`). A
 * `target` names the image a run draws (its source, "" for none), beside
 * `href` for a linked image. A `Line` is its runs and the row's background,
 * what a press on it acts on (`tag`), how many leading runs only decorate
 * (`decor`: a prompt's "› ", an indent, left out of a copy), whether it
 * continues the row above (`wrapped`, joined back by `joint` in a copy), and
 * one cell row of an image (`image`: its packed pixels, pixel width and
 * height, row, target and link target), painted after the runs before it as
 * its indent. A `LineSource` answers a
 * count and builds a line on demand for a width, so a long transcript or
 * file is never one node per line: a `LineView` asks for the visible window
 * only. No view code here, so what renders lines, and its tests, stay free
 * of the terminal tree.
 */
import { stringWidth } from "./width.ts";
import type { ImageGraphic } from "./graphics.ts";

export class Run {
  text: string;
  fg: string;
  bg: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
  live: string;
  href: string;
  target: string;

  constructor(text: string, fg: string) {
    this.text = text;
    this.fg = fg;
    this.bg = "";
    this.bold = false;
    this.dim = false;
    this.italic = false;
    this.underline = false;
    this.inverse = false;
    this.live = "";
    this.href = "";
    this.target = "";
  }

  /** A run with `text` in this run's style, its inverse and live marks included. */
  restyle(text: string): Run {
    const c = new Run(text, this.fg);
    c.bg = this.bg;
    c.bold = this.bold;
    c.dim = this.dim;
    c.italic = this.italic;
    c.underline = this.underline;
    c.inverse = this.inverse;
    c.live = this.live;
    c.href = this.href;
    c.target = this.target;
    return c;
  }
}

/** One cell row of an image on a line: packed pixels, pixel dimensions, which cell row, its target and link target, and the terminal graphic when it has one. */
export class LineImage {
  readonly pixels: Int32Array;
  readonly width: number;
  readonly height: number;
  readonly row: number;
  /** The cells the row paints, at most the image's pixel width. */
  cols: number;
  readonly target: string;
  readonly href: string;
  readonly graphic: ImageGraphic | null;

  constructor(pixels: Int32Array, width: number, height: number, row: number, target = "", href = "", cols = -1, graphic: ImageGraphic | null = null) {
    this.pixels = pixels;
    this.width = width;
    this.height = height;
    this.row = row;
    this.cols = cols > 0 ? Math.min(cols, width) : width;
    this.target = target;
    this.href = href;
    this.graphic = graphic;
  }
}

export class Line {
  runs: Run[] = [];
  bg = "";
  tag: unknown = null;
  decor = 0;
  wrapped = false;
  joint = " ";
  image: LineImage | null = null;

  /** Add a run of `text` in `fg`; answers it, for its other styles. */
  add(text: string, fg: string): Run {
    const r = new Run(text, fg);
    this.runs.push(r);
    return r;
  }

  /** The columns the runs before an image take, the image's indent. */
  prefixWidth(): number {
    let w = 0;
    for (const r of this.runs) w += stringWidth(r.text);
    return w;
  }
}

const runAt = (line: Line, column: number): Run | null => {
  let at = 0;
  for (const run of line.runs) {
    const width = stringWidth(run.text);
    if (column >= at && column < at + width) return run;
    at += width;
  }
  return null;
};

/** The href under cell `column` of `line`: a run's, or the link target of an image row's cells, "" when none. */
export const hrefAt = (line: Line, column: number): string => {
  const img = line.image;
  if (img !== null) {
    const at = line.prefixWidth();
    if (column >= at && column < at + img.cols) return img.href;
  }
  const run = runAt(line, column);
  return run !== null ? run.href : "";
};

/** The image target under cell `column` of `line`: a run's, or an image row's cells, "" when none. */
export const targetAt = (line: Line, column: number): string => {
  const img = line.image;
  if (img !== null) {
    const at = line.prefixWidth();
    if (column >= at && column < at + img.cols) return img.target;
  }
  const run = runAt(line, column);
  return run !== null ? run.target : "";
};

/**
 * What a `LineView` shows: `count` lines, each built for a width when it
 * scrolls into view. `prepare` runs before each render with the width the
 * lines get. `liveFrom` is the first line that changes on its own while it
 * is shown (a spinner, a clock) and every line after it, or `count()` when
 * none does: the view draws that tail apart and redraws it alone on each
 * tick. `copyText` is the text a copy of rows `from` (from cell `fromCell`)
 * to `to` (before cell `toCell`, -1 for the row's end) gives when the source
 * knows better than its rows (a file's own lines), or null for the rows'
 * text.
 */
export abstract class LineSource {
  prepare(_width: number): void {}
  abstract count(): number;
  abstract line(index: number, width: number): Line;

  liveFrom(): number {
    return this.count();
  }

  copyText(_from: number, _fromCell: number, _to: number, _toCell: number, _width: number): string | null {
    return null;
  }
}
