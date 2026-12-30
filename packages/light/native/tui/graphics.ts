/**
 * @lightstart/light/native/tui/graphics: the kitty graphics protocol for
 * images on terminals that draw Unicode placeholders as pixels. The terminal
 * answers a query and a cell size report, an image is sent once with a
 * virtual placement and then shown by cells carrying U+10EEEE and the row and
 * column diacritics. Everywhere else the terminal never turns graphics on and
 * images stay half blocks.
 */
import { signal } from "../../signals/index.ts";
import type { Signal } from "../../signals/index.ts";

/** The graphics protocol query: an image id, a query action and truecolor. */
export const GRAPHICS_QUERY = "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\";
/** Ask the terminal for the cell size in pixels: it answers `CSI 6 ; height ; width t`. */
export const CELL_SIZE_QUERY = "\x1b[16t";

/** How many cells a virtual placement can name with the diacritics table. */
export const MAX_PLACEMENT = 297;

/** The default cap on bytes of RGBA sent to the terminal before the least recently painted image is freed. */
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;

/** Whether `term` and `termProgram` name a terminal with the kitty graphics protocol and Unicode placeholders. */
export const placeholderTerminal = (term: string, termProgram: string): boolean => {
  const t = term.toLowerCase();
  const p = termProgram.toLowerCase();
  return t === "xterm-kitty" || t === "xterm-ghostty" || p === "ghostty" || p === "kitty";
};

/** The 297 combining marks the protocol uses for row and column numbers, in order 0..296. */
const DIACRITICS: number[] = [
  0x0305, 0x030d, 0x030e, 0x0310, 0x0312, 0x033d, 0x033e, 0x033f, 0x0346, 0x034a, 0x034b, 0x034c, 0x0350, 0x0351, 0x0352, 0x0357, 0x035b, 0x0363, 0x0364, 0x0365, 0x0366, 0x0367, 0x0368, 0x0369, 0x036a, 0x036b, 0x036c, 0x036d, 0x036e, 0x036f, 0x0483, 0x0484, 0x0485, 0x0486, 0x0487, 0x0592, 0x0593, 0x0594, 0x0595, 0x0597, 0x0598, 0x0599, 0x059c, 0x059d, 0x059e, 0x059f, 0x05a0, 0x05a1, 0x05a8, 0x05a9, 0x05ab, 0x05ac, 0x05af, 0x05c4, 0x0610, 0x0611, 0x0612, 0x0613, 0x0614, 0x0615, 0x0616, 0x0617, 0x0657, 0x0658, 0x0659, 0x065a, 0x065b, 0x065d, 0x065e, 0x06d6, 0x06d7, 0x06d8, 0x06d9, 0x06da, 0x06db, 0x06dc, 0x06df, 0x06e0, 0x06e1, 0x06e2, 0x06e4, 0x06e7, 0x06e8, 0x06eb, 0x06ec, 0x0730, 0x0732, 0x0733, 0x0735, 0x0736, 0x073a, 0x073d, 0x073f, 0x0740, 0x0741, 0x0743, 0x0745, 0x0747, 0x0749, 0x074a, 0x07eb, 0x07ec, 0x07ed, 0x07ee, 0x07ef, 0x07f0, 0x07f1, 0x07f3, 0x0816, 0x0817, 0x0818, 0x0819, 0x081b, 0x081c, 0x081d, 0x081e, 0x081f, 0x0820, 0x0821, 0x0822, 0x0823, 0x0825, 0x0826, 0x0827, 0x0829, 0x082a, 0x082b, 0x082c, 0x082d, 0x0951, 0x0953, 0x0954, 0x0f82, 0x0f83, 0x0f86, 0x0f87, 0x135d, 0x135e, 0x135f, 0x17dd, 0x193a, 0x1a17, 0x1a75, 0x1a76, 0x1a77, 0x1a78, 0x1a79, 0x1a7a, 0x1a7b, 0x1a7c, 0x1b6b, 0x1b6d, 0x1b6e, 0x1b6f, 0x1b70, 0x1b71, 0x1b72, 0x1b73, 0x1cd0, 0x1cd1, 0x1cd2, 0x1cda, 0x1cdb, 0x1ce0, 0x1dc0, 0x1dc1, 0x1dc3, 0x1dc4, 0x1dc5, 0x1dc6, 0x1dc7, 0x1dc8, 0x1dc9, 0x1dcb, 0x1dcc, 0x1dd1, 0x1dd2, 0x1dd3, 0x1dd4, 0x1dd5, 0x1dd6, 0x1dd7, 0x1dd8, 0x1dd9, 0x1dda, 0x1ddb, 0x1ddc, 0x1ddd, 0x1dde, 0x1ddf, 0x1de0, 0x1de1, 0x1de2, 0x1de3, 0x1de4, 0x1de5, 0x1de6, 0x1dfe, 0x20d0, 0x20d1, 0x20d4, 0x20d5, 0x20d6, 0x20d7, 0x20db, 0x20dc, 0x20e1, 0x20e7, 0x20e9, 0x20f0, 0x2cef, 0x2cf0, 0x2cf1, 0x2de0, 0x2de1, 0x2de2, 0x2de3, 0x2de4, 0x2de5, 0x2de6, 0x2de7, 0x2de8, 0x2de9, 0x2dea, 0x2deb, 0x2dec, 0x2ded, 0x2dee, 0x2def, 0x2df0, 0x2df1, 0x2df2, 0x2df3, 0x2df4, 0x2df5, 0x2df6, 0x2df7, 0x2df8, 0x2df9, 0x2dfa, 0x2dfb, 0x2dfc, 0x2dfd, 0x2dfe, 0x2dff, 0xa66f, 0xa67c, 0xa67d, 0xa6f0, 0xa6f1, 0xa8e0, 0xa8e1, 0xa8e2, 0xa8e3, 0xa8e4, 0xa8e5, 0xa8e6, 0xa8e7, 0xa8e8, 0xa8e9, 0xa8ea, 0xa8eb, 0xa8ec, 0xa8ed, 0xa8ee, 0xa8ef, 0xa8f0, 0xa8f1, 0xaab0, 0xaab2, 0xaab3, 0xaab7, 0xaab8, 0xaabe, 0xaabf, 0xaac1, 0xfe20, 0xfe21, 0xfe22, 0xfe23, 0xfe24, 0xfe25, 0xfe26, 0x10a0f, 0x10a38, 0x1d185, 0x1d186, 0x1d187, 0x1d188, 0x1d189, 0x1d1aa, 0x1d1ab, 0x1d1ac, 0x1d1ad, 0x1d242, 0x1d243, 0x1d244,
];

const PLACEHOLDER = "\u{10EEEE}";
const markCache: string[] = DIACRITICS.map((cp: number): string => String.fromCodePoint(cp));
const placeholderCache: Map<number, string> = new Map();

/** The placeholder cell at `row`, `col` of an image: U+10EEEE with both diacritics, cached. */
export const placeholder = (row: number, col: number): string => {
  const key = row * MAX_PLACEMENT + col;
  const hit = placeholderCache.get(key);
  if (hit !== undefined) return hit;
  const s = PLACEHOLDER + markCache[row] + markCache[col];
  placeholderCache.set(key, s);
  return s;
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of `data[from..to)`, whose length is any; every byte read once. */
const base64Slice = (data: Uint8Array, from: number, to: number): string => {
  let out = "";
  let i = from;
  while (i + 3 <= to) {
    const a = data[i];
    const b = data[i + 1];
    const c = data[i + 2];
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + B64[((b & 15) << 2) | (c >> 6)] + B64[c & 63];
    i += 3;
  }
  const left = to - i;
  if (left === 1) {
    const a = data[i];
    out += B64[a >> 2] + B64[(a & 3) << 4] + "==";
  } else if (left === 2) {
    const a = data[i];
    const b = data[i + 1];
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + B64[(b & 15) << 2] + "=";
  }
  return out;
};

/** One image the terminal holds: its id, placement cells, the RGBA bytes sent, whether it still can be drawn and when it was last painted. */
export class ImageGraphic {
  id: number;
  cols: number;
  rows: number;
  bytes: number;
  ready: boolean;
  usedAt: number;

  constructor(id: number, cols: number, rows: number, bytes: number, usedAt: number) {
    this.id = id;
    this.cols = cols;
    this.rows = rows;
    this.bytes = bytes;
    this.ready = true;
    this.usedAt = usedAt;
  }
}

/**
 * The terminal's graphics state: the query and cell-size answers, the
 * images it holds and the LRU that frees the ones painted longest ago past
 * the byte cap. Every graphics sequence of one send is one write.
 */
export class TerminalGraphics {
  on: Signal<boolean>;
  cellWidth: number;
  cellHeight: number;
  maxBytes: number;
  writer: ((s: string) => void) | null;
  answerOk: boolean;
  nextId: number;
  images: Map<number, ImageGraphic>;
  totalBytes: number;
  clock: number;

  constructor(writer: ((s: string) => void) | null = null, maxBytes: number = DEFAULT_MAX_BYTES) {
    this.on = signal(false);
    this.cellWidth = 0;
    this.cellHeight = 0;
    this.maxBytes = maxBytes;
    this.writer = writer;
    this.answerOk = false;
    this.nextId = 1;
    this.images = new Map();
    this.totalBytes = 0;
    this.clock = 0;
  }

  private updateOn(): void {
    this.on.value = this.answerOk && this.cellWidth > 0 && this.cellHeight > 0;
  }

  /** The answer to the graphics query: OK turns graphics on once the cell size is known; anything else leaves them off. */
  reportQuery(ok: boolean): void {
    this.answerOk = ok;
    this.updateOn();
  }

  /** The terminal's cell size in pixels from `CSI 6 ; height ; width t`. */
  reportCellSize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.cellWidth = Math.floor(width);
    this.cellHeight = Math.floor(height);
    this.updateOn();
  }

  /** Forget the query answer and free every image (a terminal left or re-entered). */
  reset(): void {
    this.freeAll();
    this.answerOk = false;
    this.cellWidth = 0;
    this.cellHeight = 0;
    this.updateOn();
  }

  private nextUse(): number {
    this.clock++;
    if (this.clock < 1) this.clock = 1;
    return this.clock;
  }

  /** Note that `graphic` was painted, for the LRU. */
  touch(graphic: ImageGraphic): void {
    const held = this.images.get(graphic.id);
    if (held !== graphic) return;
    graphic.usedAt = this.nextUse();
  }

  private write(s: string): void {
    const fn = this.writer;
    if (fn !== null && s.length > 0) fn(s);
  }

  private allocId(): number {
    let id = this.nextId;
    for (let tries = 0; tries < 0xffffff; tries++) {
      if (!this.images.has(id)) {
        this.nextId = id >= 0xffffff ? 1 : id + 1;
        return id;
      }
      id = id >= 0xffffff ? 1 : id + 1;
    }
    return id;
  }

  /** Send an RGBA image to the terminal as a virtual placement of `cols` by `rows` cells, or null when off or too large. */
  send(width: number, height: number, rgba: Uint8Array, cols: number, rows: number): ImageGraphic | null {
    if (!this.on.value) return null;
    if (cols < 1 || rows < 1 || cols > MAX_PLACEMENT || rows > MAX_PLACEMENT) return null;
    if (width < 1 || height < 1) return null;
    const id = this.allocId();
    const bytes = rgba.length;
    const graphic = new ImageGraphic(id, cols, rows, bytes, this.nextUse());
    this.images.set(id, graphic);
    this.totalBytes += bytes;
    const chunkSize = 3072;
    const totalChunks = rgba.length === 0 ? 1 : Math.ceil(rgba.length / chunkSize);
    let out = "";
    for (let i = 0; i < totalChunks; i++) {
      const from = i * chunkSize;
      const to = from + chunkSize < rgba.length ? from + chunkSize : rgba.length;
      const payload = base64Slice(rgba, from, to);
      const more = i < totalChunks - 1 ? 1 : 0;
      const control =
        i === 0
          ? "a=T,U=1,t=d,q=2,f=32,s=" + String(width) + ",v=" + String(height) + ",i=" + String(id) + ",c=" + String(cols) + ",r=" + String(rows) + ",m=" + String(more)
          : "m=" + String(more) + ",q=2";
      out += "\x1b_G" + control + ";" + payload + "\x1b\\";
    }
    this.write(out);
    this.evict();
    return graphic;
  }

  private evict(): void {
    while (this.totalBytes > this.maxBytes) {
      const list: ImageGraphic[] = [];
      this.images.forEach((g: ImageGraphic) => list.push(g));
      if (list.length === 0) break;
      let oldest = list[0];
      for (let i = 1; i < list.length; i++) if (list[i].usedAt < oldest.usedAt) oldest = list[i];
      this.free(oldest);
    }
  }

  /** Delete the terminal's image and mark the graphic unusable. */
  free(graphic: ImageGraphic): void {
    const held = this.images.get(graphic.id);
    graphic.ready = false;
    if (held !== graphic) return;
    this.images.delete(graphic.id);
    this.totalBytes -= graphic.bytes;
    if (this.totalBytes < 0) this.totalBytes = 0;
    this.write("\x1b_Ga=d,d=I,i=" + String(graphic.id) + ",q=2\x1b\\");
  }

  /** Delete every image the terminal holds from this run. */
  freeAll(): void {
    if (this.images.size === 0) return;
    let out = "";
    const list: ImageGraphic[] = [];
    this.images.forEach((g: ImageGraphic) => list.push(g));
    for (const g of list) {
      g.ready = false;
      out += "\x1b_Ga=d,d=I,i=" + String(g.id) + ",q=2\x1b\\";
    }
    this.images.clear();
    this.totalBytes = 0;
    this.write(out);
  }
}

let activeGraphics: TerminalGraphics | null = null;

/** Install the graphics state images send through; null leaves graphics off. */
export const setTerminalGraphics = (graphics: TerminalGraphics | null): void => {
  activeGraphics = graphics;
};

/** The installed terminal graphics state, or null. */
export const terminalGraphics = (): TerminalGraphics | null => activeGraphics;
