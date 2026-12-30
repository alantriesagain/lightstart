/**
 * @lightstart/light/native/tui/image: the terminal host's image hook and the
 * `<img>` element. Light core knows only an abstract `ImageLoader`, which an
 * app supplies with `setImageLoader`; `@lightstart/tui-image` subclasses it
 * over its `ImageStore`. An image draws as half blocks through the same cell
 * grid as `pixels.ts`, shows `[image: alt]` dim while loading or without a
 * loader, and sizes itself from its width/height in cells or the available
 * width and at most 20 rows.
 */
import { TBox, asNumberOrNull, asString, tabRowOf } from "./node.ts";
import type { PropValue } from "./node.ts";
import { ATTR_DIM, COLOR_DEFAULT, Style, TRUECOLOR_FLAG } from "./style.ts";
import { placeholder, terminalGraphics } from "./graphics.ts";
import type { ImageGraphic, TerminalGraphics } from "./graphics.ts";
import { graphemeWidth, graphemes, stringWidth } from "./width.ts";

import type { Clip } from "./paint.ts";
import type { Screen } from "./screen.ts";

/** The state string of an image still being decoded. */
export const IMAGE_LOADING = "loading";
/** The state string of an image whose pixels are ready. */
export const IMAGE_READY = "ready";
/** The state string of an image that could not be loaded. */
export const IMAGE_FAILED = "failed";

/** An image's state: loading, ready with packed RGB pixels, or failed with a short message. */
export class ImageState {
  status: string;
  message: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  pixels: Int32Array | null;
  graphic: ImageGraphic | null;

  constructor(status: string, message: string, width: number, height: number, originalWidth: number, originalHeight: number, pixels: Int32Array | null, graphic: ImageGraphic | null = null) {
    this.status = status;
    this.message = message;
    this.width = width;
    this.height = height;
    this.originalWidth = originalWidth;
    this.originalHeight = originalHeight;
    this.pixels = pixels;
    this.graphic = graphic;
  }

  static loading(): ImageState {
    return new ImageState(IMAGE_LOADING, "", 0, 0, 0, 0, null);
  }

  static failed(message: string): ImageState {
    return new ImageState(IMAGE_FAILED, message, 0, 0, 0, 0, null);
  }

  static ready(width: number, height: number, originalWidth: number, originalHeight: number, pixels: Int32Array, graphic: ImageGraphic | null = null): ImageState {
    return new ImageState(IMAGE_READY, "", width, height, originalWidth, originalHeight, pixels, graphic);
  }
}

/** What an image loader updates when a request's state changes. */
export class ImageListener {
  state: ImageState;
  onImageState: (() => void) | null;

  constructor(onImageState: (() => void) | null = null) {
    this.state = ImageState.loading();
    this.onImageState = onImageState;
  }

  update(state: ImageState): void {
    this.state = state;
    const fn = this.onImageState;
    if (fn !== null) fn();
  }
}

/** What `<img>` asks of the app: a request for a path in a cell box, and its cancellation. */
export abstract class ImageLoader {
  request(_path: string, _maxCols: number, _maxRows: number, _listener: ImageListener): void {}

  cancel(_path: string, _maxCols: number, _maxRows: number, _listener: ImageListener): void {}
}

let activeLoader: ImageLoader | null = null;

/** Install the loader `<img>` elements ask; null leaves them showing alt text. */
export const setImageLoader = (loader: ImageLoader | null): void => {
  activeLoader = loader;
};

/** The installed image loader, or null. */
export const imageLoader = (): ImageLoader | null => activeLoader;

const MAX_BOX_CELLS = 4096;
const NO_SIZE_ROWS = 20;

const clampCells = (n: number): number => {
  if (!(n > 0)) return 1;
  const v = Math.round(n);
  return v < 1 ? 1 : v > MAX_BOX_CELLS ? MAX_BOX_CELLS : v;
};

const cellRows = (pixels: number): number => {
  const rows = Math.ceil(pixels / 2);
  return rows < 1 ? 1 : rows;
};

/**
 * Paint cells `cols` by `rows` of an image at (left, top), starting at pixel row `firstRow * 2`:
 * each cell is a half block (`▀` with the top pixel in its fg and the bottom in its bg; an equal
 * pair is a space with that bg). The box's and an image line row's painting share it.
 */
export const paintImageHalfBlocks = (
  screen: Screen,
  clip: Clip,
  left: number,
  top: number,
  cols: number,
  rows: number,
  pixels: Int32Array,
  pixelWidth: number,
  pixelHeight: number,
  firstRow: number,
): void => {
  let cur: Style | null = null;
  let curFg = 0;
  let curBg = 0;
  for (let row = 0; row < rows; row++) {
    const cy = top + row;
    const y0 = (firstRow + row) * 2;
    for (let col = 0; col < cols; col++) {
      const cx = left + col;
      if (!clip.contains(cx, cy)) continue;
      const upper = y0 < pixelHeight ? pixels[y0 * pixelWidth + col] : COLOR_DEFAULT;
      const lower = y0 + 1 < pixelHeight ? pixels[(y0 + 1) * pixelWidth + col] : COLOR_DEFAULT;
      let glyph = "▀";
      let fg = upper;
      let bg = lower;
      if (upper === lower) {
        glyph = " ";
        fg = COLOR_DEFAULT;
        bg = upper;
      }
      if (cur === null || curFg !== fg || curBg !== bg) {
        cur = new Style(fg, bg, 0);
        curFg = fg;
        curBg = bg;
      }
      screen.put(cx, cy, glyph, 1, cur);
    }
  }
};

/**
 * Paint cells `cols` by `rows` of an image at (left, top), starting at pixel row `firstRow * 2`:
 * a graphic's ready image draws its placeholder cells in the image id color when graphics are
 * on, and the same box or line image falls back to half blocks otherwise. The graphic's `usedAt`
 * is set when it is painted.
 */
export const paintImage = (
  screen: Screen,
  clip: Clip,
  left: number,
  top: number,
  cols: number,
  rows: number,
  pixels: Int32Array,
  pixelWidth: number,
  pixelHeight: number,
  firstRow: number,
  graphic: ImageGraphic | null,
): void => {
  const g = terminalGraphics();
  if (graphic !== null && graphic.ready && g !== null && g.on.value) {
    g.touch(graphic);
    // The cells keep the background under them: it shows where the image is clear or falls short of its box.
    let style = new Style(TRUECOLOR_FLAG | graphic.id, COLOR_DEFAULT, 0);
    for (let row = 0; row < rows; row++) {
      const cy = top + row;
      const imageRow = firstRow + row;
      for (let col = 0; col < cols; col++) {
        const cx = left + col;
        if (!clip.contains(cx, cy)) continue;
        const under = screen.bg[cy * screen.w + cx];
        if (style.bg !== under) style = new Style(TRUECOLOR_FLAG | graphic.id, under, 0);
        screen.put(cx, cy, placeholder(imageRow, col), 1, style);
      }
    }
    return;
  }
  paintImageHalfBlocks(screen, clip, left, top, cols, rows, pixels, pixelWidth, pixelHeight, firstRow);
};

/** The `<img>` box element: `src`, `alt`, `width` and `height` in cells. */
export class TImage extends TBox {
  src: string;
  alt: string;
  givenWidth: number | null;
  givenHeight: number | null;
  listener: ImageListener;
  reqLoader: ImageLoader | null;
  reqSrc: string;
  reqCols: number;
  reqRows: number;
  lastAvail: number;
  unwatchGraphics: (() => void) | null;
  watchedGraphics: TerminalGraphics | null;
  graphicsWasOn: boolean;

  constructor() {
    super("img");
    this.src = "";
    this.alt = "";
    this.givenWidth = null;
    this.givenHeight = null;
    this.reqLoader = null;
    this.reqSrc = "";
    this.reqCols = 0;
    this.reqRows = 0;
    this.lastAvail = 0;
    this.unwatchGraphics = null;
    this.watchedGraphics = null;
    this.graphicsWasOn = false;
    this.listener = new ImageListener(() => {
      this.invalidate();
    });
    this.paintSelf = (screen: Screen, clip: Clip, x: number, y: number, w: number, h: number, style: Style): void => {
      this.paintImage(screen, clip, x, y, w, h, style);
    };
  }

  override setOwnProp(name: string, v: PropValue): boolean {
    if (name === "src") {
      this.setSrc(v === null ? "" : asString(name, v));
      return true;
    }
    if (name === "alt") {
      this.setAlt(v === null ? "" : asString(name, v));
      return true;
    }
    if (name === "width") {
      this.givenWidth = v === null ? null : asNumberOrNull(name, v);
      this.configChanged();
      return true;
    }
    if (name === "height") {
      this.givenHeight = v === null ? null : asNumberOrNull(name, v);
      this.configChanged();
      return true;
    }
    return super.setOwnProp(name, v);
  }

  setSrc(s: string): void {
    if (this.src === s) return;
    this.src = s;
    this.cancelRequest();
    this.listener.state = ImageState.loading();
    if (this.attached && this.src !== "" && this.lastAvail > 0) this.ensureRequest(this.lastAvail);
    this.invalidate();
  }

  setAlt(s: string): void {
    if (this.alt === s) return;
    this.alt = s;
    this.invalidate();
  }

  configChanged(): void {
    this.cancelRequest();
    this.listener.state = ImageState.loading();
    if (this.attached && this.src !== "" && this.lastAvail > 0) this.ensureRequest(this.lastAvail);
    this.invalidate();
  }

  private watchGraphics(): void {
    const g = terminalGraphics();
    if (g === this.watchedGraphics) return;
    const stop = this.unwatchGraphics;
    this.unwatchGraphics = null;
    if (stop !== null) stop();
    this.watchedGraphics = g;
    this.graphicsWasOn = false;
    if (g === null) return;
    this.unwatchGraphics = g.on.subscribe((on: boolean) => {
      const now = on && g.on.value;
      if (now && !this.graphicsWasOn) {
        this.graphicsWasOn = true;
        this.configChanged();
      } else this.graphicsWasOn = now;
    });
  }

  private unwatch(): void {
    const stop = this.unwatchGraphics;
    this.unwatchGraphics = null;
    this.watchedGraphics = null;
    this.graphicsWasOn = false;
    if (stop !== null) stop();
  }

  override attachedToTree(): void {
    this.watchGraphics();
    if (this.src !== "" && this.lastAvail > 0) this.ensureRequest(this.lastAvail);
  }

  override detachedFromTree(): void {
    this.cancelRequest();
    this.unwatch();
  }

  cancelRequest(): void {
    if (this.reqLoader === null || this.reqSrc === "") return;
    const loader = this.reqLoader;
    const src = this.reqSrc;
    const cols = this.reqCols;
    const rows = this.reqRows;
    this.reqLoader = null;
    this.reqSrc = "";
    this.reqCols = 0;
    this.reqRows = 0;
    loader.cancel(src, cols, rows, this.listener);
  }

  ensureRequest(availW: number): void {
    this.watchGraphics();
    const avail = availW > 0 ? Math.floor(availW) : 1;
    this.lastAvail = avail;
    const loader = activeLoader;
    if (!this.attached || this.src === "" || loader === null) {
      this.cancelRequest();
      return;
    }
    let cols = 1;
    let rows = 1;
    if (this.givenWidth !== null && this.givenHeight !== null) {
      cols = clampCells(this.givenWidth);
      rows = clampCells(this.givenHeight);
    } else if (this.givenWidth !== null) {
      cols = clampCells(this.givenWidth);
      rows = MAX_BOX_CELLS;
    } else if (this.givenHeight !== null) {
      cols = MAX_BOX_CELLS;
      rows = clampCells(this.givenHeight);
    } else {
      cols = avail < 1 ? 1 : avail > MAX_BOX_CELLS ? MAX_BOX_CELLS : avail;
      rows = NO_SIZE_ROWS;
    }
    if (this.reqLoader === loader && this.reqSrc === this.src && this.reqCols === cols && this.reqRows === rows) return;
    this.cancelRequest();
    this.reqLoader = loader;
    this.reqSrc = this.src;
    this.reqCols = cols;
    this.reqRows = rows;
    this.listener.state = ImageState.loading();
    loader.request(this.src, cols, rows, this.listener);
  }

  /** The box size in cells for an offered width: `[cols, rows]`. */
  imageSize(availW: number): number[] {
    this.ensureRequest(availW);
    const state = this.listener.state;
    let w = 1;
    let h = 1;
    if (this.givenWidth !== null && this.givenHeight !== null) {
      w = clampCells(this.givenWidth);
      h = clampCells(this.givenHeight);
    } else if (state.status === IMAGE_READY && state.width > 0 && state.height > 0) {
      w = state.width < 1 ? 1 : state.width;
      h = cellRows(state.height);
      if (this.givenWidth !== null) {
        const maxW = clampCells(this.givenWidth);
        if (w > maxW) w = maxW;
      } else if (this.givenHeight !== null) {
        const maxH = clampCells(this.givenHeight);
        if (h > maxH) h = maxH;
      } else {
        const maxW = availW > 0 ? Math.floor(availW) : 1;
        if (w > maxW) w = maxW;
        if (h > NO_SIZE_ROWS) h = NO_SIZE_ROWS;
      }
    } else if (this.givenWidth !== null) {
      w = clampCells(this.givenWidth);
      h = 1;
    } else if (this.givenHeight !== null) {
      const textW = stringWidth("[image: " + this.alt + "]");
      const maxW = availW > 0 ? Math.floor(availW) : 1;
      w = Math.min(Math.max(1, maxW), Math.max(1, textW));
      h = clampCells(this.givenHeight);
    } else {
      w = availW > 0 ? Math.floor(availW) : 1;
      if (w < 1) w = 1;
      h = 1;
    }
    if (w < 1) w = 1;
    if (h < 1) h = 1;
    return [w, h];
  }

  paintImage(screen: Screen, clip: Clip, x: number, y: number, w: number, h: number, style: Style): void {
    const pad = this.padding + (this.border ? 1 : 0);
    const tab = tabRowOf(this);
    const left = x + pad;
    const top = y + pad + tab;
    const innerW = w - pad * 2;
    const innerH = h - pad * 2 - tab;
    if (innerW <= 0 || innerH <= 0) return;
    const state = this.listener.state;
    if (state.status === IMAGE_READY && state.pixels !== null && state.width > 0 && state.height > 0) {
      const cols = state.width < innerW ? state.width : innerW;
      const rowsFull = cellRows(state.height);
      const rows = rowsFull < innerH ? rowsFull : innerH;
      paintImage(screen, clip, left, top, cols, rows, state.pixels, state.width, state.height, 0, state.graphic);
      return;
    }
    const text = "[image: " + this.alt + "]";
    const dim = style.withAttr(ATTR_DIM, true);
    let cx = left;
    for (const g of graphemes(text)) {
      const gw = graphemeWidth(g);
      if (cx + gw > left + innerW) break;
      if (clip.contains(cx, top)) screen.put(cx, top, g, gw, dim);
      cx += gw;
    }
  }

  override propsSummary(): string[] {
    const p = super.propsSummary();
    if (this.src !== "") p.push("src=" + JSON.stringify(this.src));
    if (this.alt !== "") p.push("alt=" + JSON.stringify(this.alt));
    if (this.givenWidth !== null) p.push("width=" + String(this.givenWidth));
    if (this.givenHeight !== null) p.push("height=" + String(this.givenHeight));
    return p;
  }
}
