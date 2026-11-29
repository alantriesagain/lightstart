/**
 * @lightstart/light/native/tui/vt: a terminal screen fed with another
 * program's output, for an app that shows another terminal app inside a pane.
 * `VtScreen` keeps the cells, the cursor, the title and the modes a full-screen
 * program turns on, and hands the sequences meant for the user's own terminal
 * (clipboard, notifications, the bell) to callbacks.
 */
import { Utf8Decoder } from "./input.ts";
import { Screen } from "./screen.ts";
import { ATTR_BOLD, ATTR_DIM, ATTR_INVERSE, ATTR_ITALIC, ATTR_STRIKE, ATTR_UNDERLINE, COLOR_DEFAULT, DEFAULT_STYLE, Style, TRUECOLOR_FLAG } from "./style.ts";
import { graphemeWidth, graphemes } from "./width.ts";

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const intOf = (s: string, def: number) => {
  if (s.length === 0) return def;
  const n = Number(s);
  return Number.isFinite(n) ? Math.trunc(n) : def;
};

const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n);

export class VtScreen {
  screen: Screen;
  cols: number;
  rows: number;
  cursorX: number;
  cursorY: number;
  cursorVisible: boolean;
  title: string;
  mouseReporting: boolean;
  mouseMode: number;
  mouseEncoding: string;
  bracketedPaste: boolean;
  focusReporting: boolean;
  alternateScreen: boolean;
  synchronizedOutput: boolean;
  onClipboard: ((text: string) => void) | null;
  onNotification: ((title: string, body: string) => void) | null;
  onBell: (() => void) | null;
  /** An OSC sequence with a number the screen does not handle: its number and the payload after the first `;`. */
  onPrivate: ((code: number, data: string) => void) | null;
  private pending: string;
  private style: Style;
  private regionTop: number;
  private regionBottom: number;
  private pendingWrap: boolean;
  private savedX: number;
  private savedY: number;
  private savedStyle: Style;
  private savedWrap: boolean;
  private mainScreen: Screen | null;
  private mainX: number;
  private mainY: number;
  private mainStyle: Style;
  private mainWrap: boolean;
  private lastX: number;
  private lastY: number;
  private lastGlyph: string;
  private lastWidth: number;
  private hasLast: boolean;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.screen = new Screen(cols, rows);
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorVisible = true;
    this.title = "";
    this.mouseReporting = false;
    this.mouseMode = 0;
    this.mouseEncoding = "x10";
    this.bracketedPaste = false;
    this.focusReporting = false;
    this.alternateScreen = false;
    this.synchronizedOutput = false;
    this.onClipboard = null;
    this.onNotification = null;
    this.onBell = null;
    this.onPrivate = null;
    this.pending = "";
    this.style = DEFAULT_STYLE;
    this.regionTop = 0;
    this.regionBottom = rows - 1;
    this.pendingWrap = false;
    this.savedX = 0;
    this.savedY = 0;
    this.savedStyle = DEFAULT_STYLE;
    this.savedWrap = false;
    this.mainScreen = null;
    this.mainX = 0;
    this.mainY = 0;
    this.mainStyle = DEFAULT_STYLE;
    this.mainWrap = false;
    this.lastX = 0;
    this.lastY = 0;
    this.lastGlyph = "";
    this.lastWidth = 1;
    this.hasLast = false;
  }

  /**
   * Feed a chunk of the program's output. A sequence split across two feeds
   * stays pending until the next one completes it.
   */
  feed(text: string) {
    this.pending += text;
    let i = 0;
    while (i < this.pending.length) {
      const c = this.pending.charCodeAt(i);
      if (c === 0x1b) {
        const n = this.parseEscape(i);
        if (n < 0) break;
        i += n;
        continue;
      }
      if (c < 0x20 || c === 0x7f) {
        this.handleControl(c);
        i++;
        continue;
      }
      let end = i + 1;
      while (end < this.pending.length) {
        const cc = this.pending.charCodeAt(end);
        if (cc === 0x1b || cc < 0x20 || cc === 0x7f) break;
        end++;
      }
      if (end === this.pending.length && end > i && this.pending.charCodeAt(end - 1) >= 0xd800 && this.pending.charCodeAt(end - 1) <= 0xdbff) end--;
      if (end === i) break;
      this.writeText(this.pending.slice(i, end));
      i = end;
    }
    this.pending = this.pending.slice(i);
  }

  /**
   * Change the grid size, keeping the cells that still fit and clamping the
   * cursor; the scroll region returns to the whole screen.
   */
  resize(cols: number, rows: number) {
    this.screen = this.resized(this.screen, cols, rows);
    if (this.mainScreen !== null) this.mainScreen = this.resized(this.mainScreen, cols, rows);
    this.cols = cols;
    this.rows = rows;
    this.cursorX = clamp(this.cursorX, 0, cols - 1);
    this.cursorY = clamp(this.cursorY, 0, rows - 1);
    this.regionTop = 0;
    this.regionBottom = rows - 1;
    this.pendingWrap = false;
  }

  private resized(old: Screen, cols: number, rows: number) {
    const next = new Screen(cols, rows);
    const w = cols < old.w ? cols : old.w;
    const h = rows < old.h ? rows : old.h;
    for (let y = 0; y < h; y++) {
      const src = y * old.w;
      const dst = y * cols;
      for (let x = 0; x < w; x++) {
        const si = src + x;
        const di = dst + x;
        next.glyph[di] = old.glyph[si];
        next.fg[di] = old.fg[si];
        next.bg[di] = old.bg[si];
        next.attrs[di] = old.attrs[si];
      }
    }
    return next;
  }

  private writeText(text: string) {
    for (const g of graphemes(text)) {
      const w = graphemeWidth(g);
      if (w === 0) {
        this.combine(g);
        continue;
      }
      if (this.pendingWrap) {
        this.pendingWrap = false;
        this.cursorX = 0;
        this.lineFeed();
      }
      if (w === 2 && this.cursorX >= this.cols - 1) {
        this.cursorX = 0;
        this.lineFeed();
      }
      if (this.cursorX >= this.cols) {
        this.cursorX = 0;
        this.lineFeed();
      }
      this.screen.put(this.cursorX, this.cursorY, g, w, this.style);
      this.lastX = this.cursorX;
      this.lastY = this.cursorY;
      this.lastGlyph = g;
      this.lastWidth = w;
      this.hasLast = true;
      this.cursorX += w;
      if (this.cursorX >= this.cols) {
        this.cursorX = this.cols - 1;
        this.pendingWrap = true;
      }
    }
  }

  private combine(g: string) {
    if (!this.hasLast) return;
    const combined = this.lastGlyph + g;
    this.screen.put(this.lastX, this.lastY, combined, this.lastWidth, this.style);
    this.lastGlyph = combined;
  }

  private handleControl(c: number) {
    if (c === 0x07) {
      const cb = this.onBell;
      if (cb !== null) cb();
    } else if (c === 0x08) {
      this.pendingWrap = false;
      if (this.cursorX > 0) this.cursorX--;
    } else if (c === 0x09) {
      this.pendingWrap = false;
      const next = (Math.floor(this.cursorX / 8) + 1) * 8;
      this.cursorX = next < this.cols ? next : this.cols - 1;
    } else if (c === 0x0a || c === 0x0b || c === 0x0c) {
      this.pendingWrap = false;
      this.lineFeed();
    } else if (c === 0x0d) {
      this.pendingWrap = false;
      this.cursorX = 0;
    }
  }

  private lineFeed() {
    if (this.cursorY === this.regionBottom) this.scrollUp(1);
    else if (this.cursorY < this.rows - 1) this.cursorY++;
    this.hasLast = false;
  }

  private reverseIndex() {
    if (this.cursorY === this.regionTop) this.scrollDown(1);
    else if (this.cursorY > 0) this.cursorY--;
    this.hasLast = false;
  }

  private copyRow(dst: number, src: number) {
    const w = this.cols;
    const s = src * w;
    const d = dst * w;
    for (let x = 0; x < w; x++) {
      this.screen.glyph[d + x] = this.screen.glyph[s + x];
      this.screen.fg[d + x] = this.screen.fg[s + x];
      this.screen.bg[d + x] = this.screen.bg[s + x];
      this.screen.attrs[d + x] = this.screen.attrs[s + x];
    }
  }

  private blankRow(y: number) {
    this.screen.fill(0, y, this.cols, 1, this.style);
  }

  private scrollUp(n: number) {
    const top = this.regionTop;
    const bottom = this.regionBottom;
    const count = clamp(n, 0, bottom - top + 1);
    for (let y = top; y <= bottom - count; y++) this.copyRow(y, y + count);
    for (let y = bottom - count + 1; y <= bottom; y++) this.blankRow(y);
  }

  private scrollDown(n: number) {
    const top = this.regionTop;
    const bottom = this.regionBottom;
    const count = clamp(n, 0, bottom - top + 1);
    for (let y = bottom; y >= top + count; y--) this.copyRow(y, y - count);
    for (let y = top; y < top + count; y++) this.blankRow(y);
  }

  private insertLines(n: number) {
    const y = this.cursorY;
    const bottom = this.regionBottom;
    if (y < this.regionTop || y > bottom) return;
    const count = clamp(n, 0, bottom - y + 1);
    for (let r = bottom; r >= y + count; r--) this.copyRow(r, r - count);
    for (let r = y; r < y + count; r++) this.blankRow(r);
  }

  private deleteLines(n: number) {
    const y = this.cursorY;
    const bottom = this.regionBottom;
    if (y < this.regionTop || y > bottom) return;
    const count = clamp(n, 0, bottom - y + 1);
    for (let r = y; r <= bottom - count; r++) this.copyRow(r, r + count);
    for (let r = bottom - count + 1; r <= bottom; r++) this.blankRow(r);
  }

  private insertChars(n: number) {
    const y = this.cursorY;
    const count = clamp(n, 0, this.cols - this.cursorX);
    for (let x = this.cols - 1; x >= this.cursorX + count; x--) {
      const d = y * this.cols + x;
      const s = y * this.cols + x - count;
      this.screen.glyph[d] = this.screen.glyph[s];
      this.screen.fg[d] = this.screen.fg[s];
      this.screen.bg[d] = this.screen.bg[s];
      this.screen.attrs[d] = this.screen.attrs[s];
    }
    this.screen.fill(this.cursorX, y, count, 1, this.style);
  }

  private deleteChars(n: number) {
    const y = this.cursorY;
    const count = clamp(n, 0, this.cols - this.cursorX);
    for (let x = this.cursorX; x < this.cols - count; x++) {
      const d = y * this.cols + x;
      const s = y * this.cols + x + count;
      this.screen.glyph[d] = this.screen.glyph[s];
      this.screen.fg[d] = this.screen.fg[s];
      this.screen.bg[d] = this.screen.bg[s];
      this.screen.attrs[d] = this.screen.attrs[s];
    }
    this.screen.fill(this.cols - count, y, count, 1, this.style);
  }

  private saveCursor() {
    this.savedX = this.cursorX;
    this.savedY = this.cursorY;
    this.savedStyle = this.style;
    this.savedWrap = this.pendingWrap;
  }

  private restoreCursor() {
    this.cursorX = clamp(this.savedX, 0, this.cols - 1);
    this.cursorY = clamp(this.savedY, 0, this.rows - 1);
    this.style = this.savedStyle;
    this.pendingWrap = this.savedWrap;
  }

  private enterAlt(save: boolean) {
    if (this.alternateScreen) return;
    this.alternateScreen = true;
    this.mainScreen = this.screen;
    this.mainX = this.cursorX;
    this.mainY = this.cursorY;
    this.mainStyle = this.style;
    this.mainWrap = this.pendingWrap;
    if (save) this.saveCursor();
    this.screen = new Screen(this.cols, this.rows);
    this.cursorX = 0;
    this.cursorY = 0;
    this.pendingWrap = false;
    this.hasLast = false;
  }

  private leaveAlt() {
    if (!this.alternateScreen) return;
    this.alternateScreen = false;
    if (this.mainScreen !== null) this.screen = this.mainScreen;
    this.mainScreen = null;
    this.cursorX = clamp(this.mainX, 0, this.cols - 1);
    this.cursorY = clamp(this.mainY, 0, this.rows - 1);
    this.style = this.mainStyle;
    this.pendingWrap = this.mainWrap;
    this.hasLast = false;
  }

  private reset() {
    this.screen = new Screen(this.cols, this.rows);
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorVisible = true;
    this.style = DEFAULT_STYLE;
    this.regionTop = 0;
    this.regionBottom = this.rows - 1;
    this.pendingWrap = false;
    this.hasLast = false;
    this.mainScreen = null;
    this.alternateScreen = false;
    this.mouseReporting = false;
    this.mouseMode = 0;
    this.mouseEncoding = "x10";
    this.bracketedPaste = false;
    this.focusReporting = false;
    this.synchronizedOutput = false;
    this.title = "";
  }

  private parseEscape(i: number): number {
    const s = this.pending;
    if (i + 1 >= s.length) return -1;
    const n = s.charCodeAt(i + 1);
    if (n === 0x5b) return this.parseCsi(i);
    if (n === 0x5d) return this.parseOsc(i);
    if (n === 0x50 || n === 0x5e || n === 0x5f) return this.parseString(i);
    if (n === 0x28 || n === 0x29 || n === 0x2a || n === 0x2b || n === 0x23) {
      if (i + 2 >= s.length) return -1;
      return 3;
    }
    if (n === 0x4d) {
      this.reverseIndex();
      return 2;
    }
    if (n === 0x44) {
      this.lineFeed();
      return 2;
    }
    if (n === 0x45) {
      this.cursorX = 0;
      this.lineFeed();
      return 2;
    }
    if (n === 0x37) {
      this.saveCursor();
      return 2;
    }
    if (n === 0x38) {
      this.restoreCursor();
      return 2;
    }
    if (n === 0x63) {
      this.reset();
      return 2;
    }
    if (n === 0x4f) {
      if (i + 2 >= s.length) return -1;
      return 3;
    }
    return 2;
  }

  private parseCsi(i: number): number {
    const s = this.pending;
    let j = i + 2;
    while (j < s.length) {
      const c = s.charCodeAt(j);
      if (c >= 0x40 && c <= 0x7e) {
        this.handleCsi(s.slice(i + 2, j), s.charAt(j));
        return j + 1 - i;
      }
      if (c < 0x20) return j - i;
      j++;
      if (j - i > 64) return j - i;
    }
    return -1;
  }

  private parseOsc(i: number): number {
    const s = this.pending;
    let j = i + 2;
    while (j < s.length) {
      const c = s.charCodeAt(j);
      if (c === 0x07) {
        this.handleOsc(s.slice(i + 2, j));
        return j + 1 - i;
      }
      if (c === 0x1b) {
        if (j + 1 >= s.length) return -1;
        if (s.charCodeAt(j + 1) === 0x5c) {
          this.handleOsc(s.slice(i + 2, j));
          return j + 2 - i;
        }
        j += 2;
        continue;
      }
      j++;
    }
    return -1;
  }

  private parseString(i: number): number {
    const s = this.pending;
    let j = i + 2;
    while (j < s.length) {
      if (s.charCodeAt(j) === 0x1b) {
        if (j + 1 >= s.length) return -1;
        if (s.charCodeAt(j + 1) === 0x5c) return j + 2 - i;
        j += 2;
        continue;
      }
      j++;
    }
    return -1;
  }

  private handleCsi(raw: string, final: string) {
    let body = raw;
    let prefix = "";
    if (body.length > 0) {
      const c = body.charCodeAt(0);
      if (c === 0x3f || c === 0x3e || c === 0x3d || c === 0x3c) {
        prefix = body.charAt(0);
        body = body.slice(1);
      }
    }
    const parts = body.length === 0 ? [] : body.split(";");
    const p0 = intOf(parts.length > 0 ? parts[0] : "", 1);
    const p1 = intOf(parts.length > 1 ? parts[1] : "", 1);
    if (final === "m" && prefix === "") {
      this.applySgr(body);
      return;
    }
    if (final === "h" || final === "l") {
      if (prefix === "?") this.handleModes(body, final === "h");
      return;
    }
    if (final === "A") this.cursorY = clamp(this.cursorY - p0, 0, this.rows - 1);
    else if (final === "B") this.cursorY = clamp(this.cursorY + p0, 0, this.rows - 1);
    else if (final === "C") this.cursorX = clamp(this.cursorX + p0, 0, this.cols - 1);
    else if (final === "D") this.cursorX = clamp(this.cursorX - p0, 0, this.cols - 1);
    else if (final === "E") {
      this.cursorY = clamp(this.cursorY + p0, 0, this.rows - 1);
      this.cursorX = 0;
    } else if (final === "F") {
      this.cursorY = clamp(this.cursorY - p0, 0, this.rows - 1);
      this.cursorX = 0;
    } else if (final === "G" || final === "`") this.cursorX = clamp(p0 - 1, 0, this.cols - 1);
    else if (final === "d") this.cursorY = clamp(p0 - 1, 0, this.rows - 1);
    else if (final === "H" || final === "f") {
      this.cursorY = clamp(p0 - 1, 0, this.rows - 1);
      this.cursorX = clamp(p1 - 1, 0, this.cols - 1);
    } else if (final === "J") this.eraseDisplay(parts.length > 0 ? intOf(parts[0], 0) : 0);
    else if (final === "K") this.eraseLine(parts.length > 0 ? intOf(parts[0], 0) : 0);
    else if (final === "X") this.screen.fill(this.cursorX, this.cursorY, clamp(p0, 0, this.cols - this.cursorX), 1, this.style);
    else if (final === "L") this.insertLines(p0);
    else if (final === "M") this.deleteLines(p0);
    else if (final === "@") this.insertChars(p0);
    else if (final === "P") this.deleteChars(p0);
    else if (final === "S") this.scrollUp(p0);
    else if (final === "T") this.scrollDown(p0);
    else if (final === "r") {
      const top = clamp(intOf(parts.length > 0 ? parts[0] : "", 1) - 1, 0, this.rows - 1);
      const bottom = clamp(intOf(parts.length > 1 ? parts[1] : "", this.rows) - 1, 0, this.rows - 1);
      if (top < bottom) {
        this.regionTop = top;
        this.regionBottom = bottom;
        this.cursorX = 0;
        this.cursorY = top;
      }
    } else if (final === "s") this.saveCursor();
    else if (final === "u") this.restoreCursor();
    if (final !== "m") this.pendingWrap = false;
  }

  private eraseDisplay(mode: number) {
    if (mode === 0) {
      this.screen.fill(this.cursorX, this.cursorY, this.cols - this.cursorX, 1, this.style);
      if (this.cursorY + 1 < this.rows) this.screen.fill(0, this.cursorY + 1, this.cols, this.rows - this.cursorY - 1, this.style);
    } else if (mode === 1) {
      if (this.cursorY > 0) this.screen.fill(0, 0, this.cols, this.cursorY, this.style);
      this.screen.fill(0, this.cursorY, this.cursorX + 1, 1, this.style);
    } else this.screen.fill(0, 0, this.cols, this.rows, this.style);
  }

  private eraseLine(mode: number) {
    if (mode === 0) this.screen.fill(this.cursorX, this.cursorY, this.cols - this.cursorX, 1, this.style);
    else if (mode === 1) this.screen.fill(0, this.cursorY, this.cursorX + 1, 1, this.style);
    else this.screen.fill(0, this.cursorY, this.cols, 1, this.style);
  }

  private applySgr(raw: string) {
    const parts = raw.length === 0 ? ["0"] : raw.split(";");
    let i = 0;
    while (i < parts.length) {
      const p = intOf(parts[i], 0);
      i++;
      if (p === 0) this.style = DEFAULT_STYLE;
      else if (p === 1) this.style = this.style.withAttr(ATTR_BOLD, true);
      else if (p === 2) this.style = this.style.withAttr(ATTR_DIM, true);
      else if (p === 3) this.style = this.style.withAttr(ATTR_ITALIC, true);
      else if (p === 4 || p === 21) this.style = this.style.withAttr(ATTR_UNDERLINE, true);
      else if (p === 7) this.style = this.style.withAttr(ATTR_INVERSE, true);
      else if (p === 9) this.style = this.style.withAttr(ATTR_STRIKE, true);
      else if (p === 22) this.style = this.style.withAttr(ATTR_BOLD, false).withAttr(ATTR_DIM, false);
      else if (p === 23) this.style = this.style.withAttr(ATTR_ITALIC, false);
      else if (p === 24) this.style = this.style.withAttr(ATTR_UNDERLINE, false);
      else if (p === 27) this.style = this.style.withAttr(ATTR_INVERSE, false);
      else if (p === 29) this.style = this.style.withAttr(ATTR_STRIKE, false);
      else if (p >= 30 && p <= 37) this.style = this.style.withFg(p - 30);
      else if (p === 39) this.style = this.style.withFg(COLOR_DEFAULT);
      else if (p >= 40 && p <= 47) this.style = this.style.withBg(p - 40);
      else if (p === 49) this.style = this.style.withBg(COLOR_DEFAULT);
      else if (p >= 90 && p <= 97) this.style = this.style.withFg(p - 90 + 8);
      else if (p >= 100 && p <= 107) this.style = this.style.withBg(p - 100 + 8);
      else if (p === 38 || p === 48) {
        if (i >= parts.length) break;
        const mode = intOf(parts[i], 0);
        i++;
        let color = COLOR_DEFAULT;
        if (mode === 5) {
          color = clamp(intOf(parts.length > i ? parts[i] : "", 0), 0, 255);
          i++;
        } else if (mode === 2) {
          const r = clamp(intOf(parts.length > i ? parts[i] : "", 0), 0, 255);
          const g = clamp(intOf(parts.length > i + 1 ? parts[i + 1] : "", 0), 0, 255);
          const b = clamp(intOf(parts.length > i + 2 ? parts[i + 2] : "", 0), 0, 255);
          color = TRUECOLOR_FLAG | (r << 16) | (g << 8) | b;
          i += 3;
        }
        if (p === 38) this.style = this.style.withFg(color);
        else this.style = this.style.withBg(color);
      }
    }
  }

  private handleModes(raw: string, on: boolean) {
    const parts = raw.length === 0 ? [] : raw.split(";");
    for (const part of parts) {
      const mode = intOf(part, 0);
      if (mode === 25) this.cursorVisible = on;
      else if (mode === 1000 || mode === 1002 || mode === 1003) {
        if (on) {
          this.mouseMode = mode;
          this.mouseReporting = true;
        } else if (this.mouseMode === mode) {
          this.mouseMode = 0;
          this.mouseReporting = false;
        }
      } else if (mode === 1006) this.mouseEncoding = on ? "sgr" : "x10";
      else if (mode === 1015) this.mouseEncoding = on ? "urxvt" : "x10";
      else if (mode === 2004) this.bracketedPaste = on;
      else if (mode === 1004) this.focusReporting = on;
      else if (mode === 1049) {
        if (on) this.enterAlt(true);
        else this.leaveAlt();
      } else if (mode === 1047 || mode === 47) {
        if (on) this.enterAlt(false);
        else this.leaveAlt();
      } else if (mode === 2026) this.synchronizedOutput = on;
    }
  }

  private handleOsc(payload: string) {
    const semi = payload.indexOf(";");
    const code = semi < 0 ? payload : payload.slice(0, semi);
    const rest = semi < 0 ? "" : payload.slice(semi + 1);
    if (code === "0" || code === "2") this.title = rest;
    else if (code === "52") {
      const cut = rest.indexOf(";");
      const data = cut < 0 ? rest : rest.slice(cut + 1);
      if (data.length > 0 && data !== "?") {
        const cb = this.onClipboard;
        if (cb !== null) cb(this.decodeBase64(data));
      }
    } else if (code === "777") {
      const parts = rest.split(";");
      if (parts.length > 0 && parts[0] === "notify") {
        const title = parts.length > 1 ? parts[1] : "";
        const body = parts.length > 2 ? parts.slice(2).join(";") : "";
        this.notify(title, body);
      } else this.notify("", rest);
    } else if (code === "9" || code === "99") this.notify("", rest);
    else {
      const cb = this.onPrivate;
      if (cb !== null && code.length > 0) cb(intOf(code, -1), rest);
    }
  }

  private notify(title: string, body: string) {
    const cb = this.onNotification;
    if (cb !== null) cb(title, body);
  }

  private decodeBase64(data: string) {
    const bytes: number[] = [];
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < data.length; i++) {
      const ch = data.charAt(i);
      if (ch === "=") break;
      const v = BASE64.indexOf(ch);
      if (v < 0) continue;
      buffer = (buffer << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 255);
      }
    }
    if (bytes.length === 0) return "";
    return new Utf8Decoder().write(new Uint8Array(bytes));
  }
}
