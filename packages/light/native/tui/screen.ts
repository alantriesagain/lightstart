/**
 * @lightstart/light/native/tui/screen: a cell grid double buffer and the diff
 * that turns two frames into the smallest escape stream.
 */
import { CSI, SYNC_END, SYNC_START, cup, sgrTransition } from "./ansi.ts";
import { COLOR_DEFAULT, Style } from "./style.ts";

const SPACE = 0x20;
const PLACEHOLDER = 0x10eeee;
const CONT = 0xffffffff;
const INTERNED = 0x80000000;

const internTable: string[] = [];
const internIndex: Map<string, number> = new Map();

const internGlyph = (g: string) => {
  const cp = g.codePointAt(0) ?? SPACE;
  const single = cp > 0xffff ? g.length === 2 : g.length === 1;
  if (single) return cp;
  let i = internIndex.get(g);
  if (i === undefined) {
    i = internTable.length;
    internTable.push(g);
    internIndex.set(g, i);
  }
  return i | INTERNED;
};

const glyphString = (code: number) => {
  if (code === CONT) return "";
  if ((code & INTERNED) !== 0 && code !== CONT) return internTable[code & 0x7fffffff];
  return String.fromCodePoint(code);
};

export class Screen {
  w: number;
  h: number;
  glyph: Uint32Array;
  fg: Int32Array;
  bg: Int32Array;
  attrs: Uint8Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.glyph = new Uint32Array(n);
    this.fg = new Int32Array(n);
    this.bg = new Int32Array(n);
    this.attrs = new Uint8Array(n);
    this.clear();
  }

  clear() {
    this.glyph.fill(SPACE);
    this.fg.fill(COLOR_DEFAULT);
    this.bg.fill(COLOR_DEFAULT);
    this.attrs.fill(0);
  }

  /**
   * Write one grapheme of `width` cells at (x, y); writes outside the grid are dropped.
   */
  put(x: number, y: number, g: string, width: number, style: Style) {
    if (x < 0 || y < 0 || y >= this.h || x >= this.w) return;
    const i = y * this.w + x;
    if (this.glyph[i] === CONT && x > 0) this.glyph[i - 1] = SPACE;
    this.glyph[i] = width === 0 ? SPACE : internGlyph(g);
    this.fg[i] = style.fg;
    this.bg[i] = style.bg;
    this.attrs[i] = style.attrs;
    if (width === 2)
      if (x + 1 < this.w) {
        this.glyph[i + 1] = CONT;
        this.fg[i + 1] = style.fg;
        this.bg[i + 1] = style.bg;
        this.attrs[i + 1] = style.attrs;
        if (x + 2 < this.w && this.glyph[i + 2] === CONT) this.glyph[i + 2] = SPACE;
      } else this.glyph[i] = SPACE;
     else if (x + 1 < this.w && this.glyph[i + 1] === CONT) this.glyph[i + 1] = SPACE;
  }

  /**
   * Fill a rectangle with spaces in `style`, clipped to the grid.
   */
  fill(x: number, y: number, w: number, h: number, style: Style) {
    const x0 = x < 0 ? 0 : x;
    const y0 = y < 0 ? 0 : y;
    const x1 = x + w > this.w ? this.w : x + w;
    const y1 = y + h > this.h ? this.h : y + h;
    for (let yy = y0; yy < y1; yy++) {
      const row = yy * this.w;
      for (let xx = x0; xx < x1; xx++) {
        const i = row + xx;
        this.glyph[i] = SPACE;
        this.fg[i] = style.fg;
        this.bg[i] = style.bg;
        this.attrs[i] = style.attrs;
      }
    }
  }

  /**
   * Set only the background of every cell of a rectangle, keeping glyph,
   * foreground and attributes; clipped to the grid.
   */
  setBg(x: number, y: number, w: number, h: number, bg: number) {
    const x0 = x < 0 ? 0 : x;
    const y0 = y < 0 ? 0 : y;
    const x1 = x + w > this.w ? this.w : x + w;
    const y1 = y + h > this.h ? this.h : y + h;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.bg[yy * this.w + xx] = bg;
  }

  /**
   * Set an attribute bit on every cell of a rectangle, clipped to the grid.
   */
  addAttr(x: number, y: number, w: number, h: number, bit: number) {
    const x0 = x < 0 ? 0 : x;
    const y0 = y < 0 ? 0 : y;
    const x1 = x + w > this.w ? this.w : x + w;
    const y1 = y + h > this.h ? this.h : y + h;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.attrs[yy * this.w + xx] |= bit;
  }

  styleAt(i: number) {
    return new Style(this.fg[i], this.bg[i], this.attrs[i]);
  }

  rowText(y: number, from = 0, to = this.w) {
    let s = "";
    const row = y * this.w;
    for (let x = Math.max(0, from); x < Math.min(to, this.w); x++) {
      const g = glyphString(this.glyph[row + x]);
      s += g.length > 0 && g.codePointAt(0) === PLACEHOLDER ? " " : g;
    }
    return s;
  }

  text() {
    const rows: string[] = [];
    for (let y = 0; y < this.h; y++) {
      let row = this.rowText(y);
      let end = row.length;
      while (end > 0 && row[end - 1] === " ") end--;
      row = row.slice(0, end);
      rows.push(row);
    }
    while (rows.length > 0 && rows[rows.length - 1].length === 0) rows.pop();
    return rows.join("\n");
  }

  copyFrom(o: Screen) {
    this.glyph.set(o.glyph);
    this.fg.set(o.fg);
    this.bg.set(o.bg);
    this.attrs.set(o.attrs);
  }
}

const GAP = 4;

/**
 * The bytes writing the unchanged cells from `from` up to `to` of `row`
 * would take, styles included. A continuation cell rides on the wide glyph
 * before it and is not written on its own.
 */
const gapWriteCost = (back: Screen, row: number, from: number, to: number, style: Style | null, a: Style, b: Style) => {
  let cost = 0;
  let cur = style;
  for (let j = from; j < to; j++) {
    const k = row + j;
    const g = back.glyph[k];
    if (g === CONT) continue;
    const next = cur === a ? b : a;
    next.fg = back.fg[k];
    next.bg = back.bg[k];
    next.attrs = back.attrs[k];
    cost += sgrTransition(cur, next).length + glyphString(g).length;
    cur = next;
    if (j + 1 < back.w && back.glyph[k + 1] === CONT) j++;
  }
  return cost;
};

/**
 * The escape stream that updates a terminal showing `front` to show
 * `back`, wrapped in synchronized-output markers; empty when nothing
 * changed. `front` is updated to match. A row with no change is skipped
 * after one comparison pass; inside a changed row an unchanged run shorter
 * than `GAP` cells is rewritten when that is fewer bytes than a cursor move.
 */
export const diffScreens = (front: Screen, back: Screen) => {
  let out = "";
  let curX = -1;
  let curY = -1;
  const spare = new Style(0, 0, 0);
  const held = new Style(0, 0, 0);
  const gapA = new Style(0, 0, 0);
  const gapB = new Style(0, 0, 0);
  let style: Style | null = null;
  const w = back.w;
  for (let y = 0; y < back.h; y++) {
    const row = y * w;
    let first = -1;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (back.glyph[i] !== front.glyph[i] || back.fg[i] !== front.fg[i] || back.bg[i] !== front.bg[i] || back.attrs[i] !== front.attrs[i]) {
        first = x;
        break;
      }
    }
    if (first < 0) continue;
    for (let x = first; x < w; x++) {
      const i = row + x;
      const g = back.glyph[i];
      const same = g === front.glyph[i] && back.fg[i] === front.fg[i] && back.bg[i] === front.bg[i] && back.attrs[i] === front.attrs[i];
      if (same) continue;
      front.glyph[i] = g;
      front.fg[i] = back.fg[i];
      front.bg[i] = back.bg[i];
      front.attrs[i] = back.attrs[i];
      if (g === CONT) continue;
      if (curX !== x || curY !== y) {
        let written = false;
        if (curY === y && curX >= 0 && curX < x && back.glyph[row + curX] !== CONT) {
          const gap = x - curX;
          if (gap < GAP && gapWriteCost(back, row, curX, x, style, gapA, gapB) < cup(x, y).length) {
            for (let j = curX; j < x; j++) {
              const k = row + j;
              const gapGlyph = back.glyph[k];
              if (gapGlyph === CONT) continue;
              const next: Style = style === spare ? held : spare;
              next.fg = back.fg[k];
              next.bg = back.bg[k];
              next.attrs = back.attrs[k];
              out += sgrTransition(style, next);
              style = next;
              out += glyphString(gapGlyph);
              const wide = j + 1 < w && back.glyph[k + 1] === CONT;
              curX += wide ? 2 : 1;
              if (wide) j++;
            }
            written = true;
          }
        }
        if (!written) {
          out += cup(x, y);
          curX = x;
          curY = y;
        }
      }
      const next: Style = style === spare ? held : spare;
      next.fg = back.fg[i];
      next.bg = back.bg[i];
      next.attrs = back.attrs[i];
      out += sgrTransition(style, next);
      style = next;
      out += glyphString(g);
      const wide = x + 1 < w && back.glyph[i + 1] === CONT;
      curX += wide ? 2 : 1;
      if (wide) {
        front.glyph[i + 1] = CONT;
        front.fg[i + 1] = back.fg[i + 1];
        front.bg[i + 1] = back.bg[i + 1];
        front.attrs[i + 1] = back.attrs[i + 1];
        x++;
      }
    }
  }
  if (out.length === 0) return "";
  return SYNC_START + out + CSI + "0m" + SYNC_END;
};
