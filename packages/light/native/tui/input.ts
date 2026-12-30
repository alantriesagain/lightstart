/**
 * @lightstart/light/native/tui/input: bytes from the terminal into key events.
 * CSI and SS3 sequences with modifiers, the kitty keyboard protocol's `u`
 * form, bracketed paste, SGR mouse reports, focus reports, Alt as an ESC prefix, control
 * characters, and UTF-8 text split into graphemes.
 */
import { KeyEvent, MouseEvent, WheelEvent } from "./events.ts";
import { graphemes } from "./width.ts";

const TILDE_KEYS: Map<number, string> = new Map([
  [1, "home"],
  [2, "insert"],
  [3, "delete"],
  [4, "end"],
  [5, "pageup"],
  [6, "pagedown"],
  [7, "home"],
  [8, "end"],
  [11, "f1"],
  [12, "f2"],
  [13, "f3"],
  [14, "f4"],
  [15, "f5"],
  [17, "f6"],
  [18, "f7"],
  [19, "f8"],
  [20, "f9"],
  [21, "f10"],
  [23, "f11"],
  [24, "f12"],
]);

const LETTER_KEYS: Map<string, string> = new Map([
  ["A", "up"],
  ["B", "down"],
  ["C", "right"],
  ["D", "left"],
  ["H", "home"],
  ["F", "end"],
  ["P", "f1"],
  ["Q", "f2"],
  ["R", "f3"],
  ["S", "f4"],
]);

/** The kitty protocol's private-use function keys that have an existing name: f13 to f35 and the keypad's arrows and editing keys. */
const FUNCTIONAL_KEYS: Map<number, string> = new Map([
  [57376, "f13"],
  [57377, "f14"],
  [57378, "f15"],
  [57379, "f16"],
  [57380, "f17"],
  [57381, "f18"],
  [57382, "f19"],
  [57383, "f20"],
  [57384, "f21"],
  [57385, "f22"],
  [57386, "f23"],
  [57387, "f24"],
  [57388, "f25"],
  [57389, "f26"],
  [57390, "f27"],
  [57391, "f28"],
  [57392, "f29"],
  [57393, "f30"],
  [57394, "f31"],
  [57395, "f32"],
  [57396, "f33"],
  [57397, "f34"],
  [57398, "f35"],
  [57414, "enter"],
  [57417, "left"],
  [57418, "right"],
  [57419, "up"],
  [57420, "down"],
  [57421, "pageup"],
  [57422, "pagedown"],
  [57423, "home"],
  [57424, "end"],
  [57425, "insert"],
  [57426, "delete"],
]);

/** The kitty protocol's keypad keys that type a character. */
const KEYPAD_TEXT: Map<number, string> = new Map([
  [57399, "0"],
  [57400, "1"],
  [57401, "2"],
  [57402, "3"],
  [57403, "4"],
  [57404, "5"],
  [57405, "6"],
  [57406, "7"],
  [57407, "8"],
  [57408, "9"],
  [57409, "."],
  [57410, "/"],
  [57411, "*"],
  [57412, "-"],
  [57413, "+"],
  [57415, "="],
  [57416, ","],
]);

const PASTE_END = "\x1b[201~";

/** The modifier value of a kitty field (`mods[:event]`), 1 when absent or malformed. */
const modifierOf = (part: string): number => {
  const colon = part.indexOf(":");
  const n = Number(colon >= 0 ? part.slice(0, colon) : part);
  return Number.isFinite(n) && n > 0 ? n : 1;
};

/** The event type of a kitty field (`mods[:event]`), 1 (a press) when absent. */
const eventOf = (part: string): number => {
  const colon = part.indexOf(":");
  if (colon < 0) return 1;
  const n = Number(part.slice(colon + 1));
  return Number.isFinite(n) && n > 0 ? n : 1;
};

const hexDigit = (ch: string): number => {
  const c = ch.charCodeAt(0);
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 97 && c <= 102) return c - 87;
  if (c >= 65 && c <= 70) return c - 55;
  return -1;
};

/** One OSC 11 colour channel, 1 to 4 hex digits, scaled to 0..255; -1 when it is not one. */
const channelByte = (part: string): number => {
  const s = part.trim();
  if (s.length < 1 || s.length > 4) return -1;
  let v = 0;
  for (let i = 0; i < s.length; i++) {
    const d = hexDigit(s[i]);
    if (d < 0) return -1;
    v = v * 16 + d;
  }
  const max = Math.pow(16, s.length) - 1;
  return Math.round((v * 255) / max);
};

/** An incremental UTF-8 decoder: a multi-byte sequence split across chunks completes with the next one. */
export class Utf8Decoder {
  pending: number[];

  constructor() {
    this.pending = [];
  }

  /**
   * @returns the text the bytes so far complete
   */
  write(chunk: Uint8Array): string {
    const bytes = this.pending;
    for (let i = 0; i < chunk.length; i++) bytes.push(chunk[i]);
    let out = "";
    let i = 0;
    while (i < bytes.length) {
      const b = bytes[i];
      let need = 0;
      let cp = 0;
      if (b < 0x80)
        cp = b;
       else if ((b & 0xe0) === 0xc0) {
        need = 1;
        cp = b & 0x1f;
      } else if ((b & 0xf0) === 0xe0) {
        need = 2;
        cp = b & 0x0f;
      } else if ((b & 0xf8) === 0xf0) {
        need = 3;
        cp = b & 0x07;
      } else {
        out += "\ufffd";
        i++;
        continue;
      }
      if (i + need >= bytes.length) break;
      let ok = true;
      for (let k = 1; k <= need; k++) {
        const c = bytes[i + k];
        if ((c & 0xc0) !== 0x80) {
          ok = false;
          break;
        }
        cp = (cp << 6) | (c & 0x3f);
      }
      if (!ok) {
        out += "\ufffd";
        i++;
        continue;
      }
      out += String.fromCodePoint(cp);
      i += need + 1;
    }
    this.pending = bytes.slice(i);
    return out;
  }
}

export class InputDecoder {
  deliver: (e: KeyEvent) => void;
  onMouse: ((e: MouseEvent) => void) | null;
  onWheel: ((e: WheelEvent) => void) | null;
  /** The terminal's focus reports (mode 1004): `CSI I` as it gains the focus, `CSI O` as it loses it. */
  onFocusReport: ((focused: boolean) => void) | null;
  /** The terminal's answer to the background query (OSC 11), as `#rrggbb`; a terminal that does not answer sends none. */
  onBackground: ((hex: string) => void) | null;
  /** The terminal's answer to the graphics query: true only for `G i=31;OK`, false for any other answer of i=31. */
  onGraphicsReply: ((ok: boolean) => void) | null;
  /** The terminal's cell size in pixels from `CSI 6 ; height ; width t` as (width, height). */
  onCellSize: ((width: number, height: number) => void) | null;
  dec: Utf8Decoder;
  buf: string;
  pasting: boolean;
  pasteBuf: string;
  escArmed: boolean;
  escGeneration: number;
  escTimeoutMs: number;

  constructor(deliver: (e: KeyEvent) => void) {
    this.deliver = deliver;
    this.onMouse = null;
    this.onWheel = null;
    this.onFocusReport = null;
    this.onBackground = null;
    this.onGraphicsReply = null;
    this.onCellSize = null;
    this.dec = new Utf8Decoder();
    this.buf = "";
    this.pasting = false;
    this.pasteBuf = "";
    this.escArmed = false;
    this.escGeneration = 0;
    this.escTimeoutMs = 30;
  }

  push(chunk: Uint8Array) {
    this.buf += this.dec.write(chunk);
    this.drain();
  }

  /**
   * Feed decoded text, for tests.
   */
  pushText(text: string) {
    this.buf += text;
    this.drain();
  }

  flushEscape() {
    this.escArmed = false;
    if (this.buf === "\x1b") {
      this.buf = "";
      this.deliver(new KeyEvent("escape", "", false, false, false));
    } else if (this.buf.startsWith("\x1b")) {
      this.buf = this.buf.slice(1);
      this.drain();
    }
  }

  armTimer() {
    if (this.escArmed || this.escTimeoutMs <= 0) return;
    this.escArmed = true;
    this.escGeneration++;
    const generation = this.escGeneration;
    setTimeout(() => {
      if (this.escArmed && generation === this.escGeneration) this.flushEscape();
    }, this.escTimeoutMs);
  }

  cancelTimer() {
    this.escArmed = false;
  }

  drain() {
    while (this.buf.length > 0) {
      if (this.pasting) {
        const end = this.buf.indexOf(PASTE_END);
        if (end === -1) {
          const keep = Math.min(this.buf.length, PASTE_END.length - 1);
          this.pasteBuf += this.buf.slice(0, this.buf.length - keep);
          this.buf = this.buf.slice(this.buf.length - keep);
          return;
        }
        this.pasteBuf += this.buf.slice(0, end);
        this.buf = this.buf.slice(end + PASTE_END.length);
        this.pasting = false;
        const text = this.pasteBuf.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
        this.pasteBuf = "";
        this.deliver(new KeyEvent("paste", text, false, false, false));
        continue;
      }
      const c = this.buf.charCodeAt(0);
      if (c === 0x1b) {
        const consumed = this.decodeEscape();
        if (consumed === 0) {
          this.armTimer();
          return;
        }
        this.cancelTimer();
        this.buf = this.buf.slice(consumed);
        continue;
      }
      this.cancelTimer();
      if (c < 0x20 || c === 0x7f) {
        this.buf = this.buf.slice(1);
        this.emitControl(c, false);
        continue;
      }
      let end = 1;
      while (end < this.buf.length) {
        const cc = this.buf.charCodeAt(end);
        if (cc < 0x20 || cc === 0x7f) break;
        end++;
      }
      const text = this.buf.slice(0, end);
      this.buf = this.buf.slice(end);
      for (const g of graphemes(text)) this.deliver(new KeyEvent("char", g, false, false, false));
    }
  }

  emitControl(c: number, alt: boolean) {
    if (c === 0x0d) this.deliver(new KeyEvent("enter", "", false, alt, false));
    else if (c === 0x09) this.deliver(new KeyEvent("tab", "", false, alt, false));
    else if (c === 0x7f || c === 0x08) this.deliver(new KeyEvent("backspace", "", c === 0x08, alt, false));
    else if (c === 0x1b) this.deliver(new KeyEvent("escape", "", false, alt, false));
    else if (c === 0x00) this.deliver(new KeyEvent("char", " ", true, alt, false));
    else if (c >= 0x01 && c <= 0x1a) this.deliver(new KeyEvent("char", String.fromCharCode(c + 96), true, alt, false));
    else this.deliver(new KeyEvent("char", String.fromCharCode(c + 64), true, alt, false));
  }

  /** @returns the characters one escape sequence at the start of the buffer took, 0 when incomplete */
  decodeEscape(): number {
    const b = this.buf;
    if (b.length < 2) return 0;
    const n = b[1];
    if (n === "]") return this.decodeOsc(b);
    if (n === "P" || n === "_" || n === "^" || n === "X") return this.decodeString(b);
    if (n === "[") {
      let i = 2;
      while (i < b.length) {
        const cc = b.charCodeAt(i);
        if (cc >= 0x40 && cc <= 0x7e) break;
        i++;
        if (i - 2 > 32) return i;
      }
      if (i >= b.length) return 0;
      const params = b.slice(2, i);
      const final = b[i];
      this.emitCsi(params, final);
      return i + 1;
    }
    if (n === "O") {
      if (b.length < 3) return 0;
      const key = LETTER_KEYS.get(b[2]);
      if (key !== undefined) this.deliver(new KeyEvent(key, "", false, false, false));
      return 3;
    }
    const cc = b.charCodeAt(1);
    if (cc === 0x1b) {
      this.deliver(new KeyEvent("escape", "", false, false, false));
      return 1;
    }
    if (cc < 0x20 || cc === 0x7f) {
      this.emitControl(cc, true);
      return 2;
    }
    const g = graphemes(b.slice(1))[0];
    this.deliver(new KeyEvent("char", g, false, true, false));
    return 1 + g.length;
  }

  emitCsi(params: string, final: string) {
    if (final === "~" && params === "200") {
      this.pasting = true;
      this.pasteBuf = "";
      return;
    }
    if (params.startsWith("<") && (final === "M" || final === "m")) {
      this.emitMouse(params.slice(1), final === "M");
      return;
    }
    if (params.length === 0 && (final === "I" || final === "O")) {
      if (this.onFocusReport !== null) this.onFocusReport(final === "I");
      return;
    }
    const parts = params.length > 0 ? params.split(";") : [];
    if (final === "t" && parts.length >= 3 && parts[0] === "6") {
      const height = Number(parts[1]);
      const width = Number(parts[2]);
      if (Number.isFinite(height) && Number.isFinite(width) && height > 0 && width > 0 && this.onCellSize !== null) this.onCellSize(width, height);
      return;
    }
    const first = parts.length > 0 ? parts[0] : "";
    const modPart = parts.length > 1 ? parts[1] : "";
    const mod = modifierOf(modPart);
    const bits = mod > 1 ? mod - 1 : 0;
    const shift = (bits & 1) !== 0;
    const alt = (bits & 2) !== 0;
    const ctrl = (bits & 4) !== 0;
    const event = eventOf(modPart);
    if (event === 3) return;
    if (final === "~") {
      const p0 = first.length > 0 ? Number(first) : 1;
      if (p0 === 27) {
        const cp = parts.length > 2 ? Number(parts[2]) : NaN;
        this.emitKeyCode(cp, ctrl, alt, shift);
        return;
      }
      const key = TILDE_KEYS.get(p0);
      if (key !== undefined) this.deliver(new KeyEvent(key, "", ctrl, alt, shift));
      return;
    }
    if (final === "Z") {
      this.deliver(new KeyEvent("tab", "", false, false, true));
      return;
    }
    if (final === "u") {
      const cp = first.length > 0 ? Number(first.split(":")[0]) : NaN;
      this.emitKeyCode(cp, ctrl, alt, shift);
      return;
    }
    const key = LETTER_KEYS.get(final);
    if (key !== undefined) this.deliver(new KeyEvent(key, "", ctrl, alt, shift));
  }

  /** A kitty protocol key code, or an xterm modifyOtherKeys one, as the event the legacy decoder gave for it. */
  emitKeyCode(cp: number, ctrl: boolean, alt: boolean, shift: boolean) {
    if (!Number.isFinite(cp) || cp <= 0) return;
    if (cp === 27) this.deliver(new KeyEvent("escape", "", ctrl, alt, shift));
    else if (cp === 13) this.deliver(new KeyEvent("enter", "", ctrl, alt, shift));
    else if (cp === 9) this.deliver(new KeyEvent("tab", "", ctrl, alt, shift));
    else if (cp === 127 || cp === 8) this.deliver(new KeyEvent("backspace", "", ctrl || cp === 8, alt, shift));
    else {
      const key = FUNCTIONAL_KEYS.get(cp);
      if (key !== undefined) this.deliver(new KeyEvent(key, "", ctrl, alt, shift));
      else {
        const text = KEYPAD_TEXT.get(cp);
        if (text !== undefined) this.deliver(new KeyEvent("char", text, ctrl, alt, shift));
        else this.deliver(new KeyEvent("char", String.fromCodePoint(cp), ctrl, alt, shift));
      }
    }
  }

  /** An OSC starts with `ESC ]` and ends with BEL or ST; a background reply (OSC 11) is kept, any other is swallowed. */
  decodeOsc(b: string): number {
    for (let i = 2; i < b.length; i++) {
      const c = b.charCodeAt(i);
      if (c === 0x07) {
        this.handleOsc(b.slice(2, i));
        return i + 1;
      }
      if (c === 0x1b && i + 1 < b.length && b[i + 1] === "\\") {
        this.handleOsc(b.slice(2, i));
        return i + 2;
      }
    }
    return 0;
  }

  /** A DCS, APC, PM or SOS string, ended by ST; an APC graphics reply is kept, the rest swallowed whole. */
  decodeString(b: string): number {
    for (let i = 2; i + 1 < b.length; i++)
      if (b.charCodeAt(i) === 0x1b && b[i + 1] === "\\") {
        if (b[1] === "_") this.handleApc(b.slice(2, i));
        return i + 2;
      }
    return 0;
  }

  /** An APC graphics reply: `G i=31;OK` turns graphics on, any other answer for i=31 turns them off; others are swallowed. */
  handleApc(payload: string): void {
    if (!payload.startsWith("G")) return;
    const semi = payload.indexOf(";");
    const control = semi >= 0 ? payload.slice(1, semi) : payload.slice(1);
    let id = -1;
    for (const part of control.split(",")) {
      if (part.startsWith("i=")) {
        const n = Number(part.slice(2));
        if (Number.isFinite(n)) id = n;
      }
    }
    if (id !== 31) return;
    const body = semi >= 0 ? payload.slice(semi + 1) : "";
    if (this.onGraphicsReply !== null) this.onGraphicsReply(control === "i=31" && body === "OK");
  }

  handleOsc(payload: string) {
    if (!payload.startsWith("11;rgb:")) return;
    const channels = payload.slice(7).split("/");
    if (channels.length < 3) return;
    let hex = "#";
    for (let i = 0; i < 3; i++) {
      const v = channelByte(channels[i]);
      if (v < 0) return;
      hex += (v < 16 ? "0" : "") + v.toString(16);
    }
    if (this.onBackground !== null) this.onBackground(hex);
  }

  /**
   * An SGR mouse report: `CSI < b ; x ; y M` for a press, `m` for a release.
   * The low bits of `b` are the button, 4 shift, 8 alt, 16 ctrl, 32 motion,
   * 64 the wheel (64 up, 65 down); motion with button 3 (none held) is `mousehover`.
   */
  emitMouse(params: string, pressed: boolean) {
    const parts = params.split(";");
    if (parts.length < 3) return;
    const b = Number(parts[0]);
    const x = Number(parts[1]) - 1;
    const y = Number(parts[2]) - 1;
    if (!Number.isFinite(b) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const shift = (b & 4) !== 0;
    const alt = (b & 8) !== 0;
    const ctrl = (b & 16) !== 0;
    if ((b & 64) !== 0) {
      if (this.onWheel !== null) this.onWheel(new WheelEvent(x, y, (b & 1) === 0 ? -1 : 1, ctrl, alt, shift));
      return;
    }
    const button = b & 3;
    const motion = (b & 32) !== 0;
    const type = motion ? (button === 3 ? "mousehover" : "mousemove") : pressed ? "mousedown" : "mouseup";
    if (this.onMouse !== null) this.onMouse(new MouseEvent(type, x, y, button === 3 ? 0 : button, ctrl, alt, shift));
  }
}
