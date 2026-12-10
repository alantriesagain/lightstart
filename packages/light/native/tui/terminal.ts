/**
 * @lightstart/light/native/tui/terminal: raw-mode setup and teardown. Everything
 * is idempotent so every exit path restores the terminal exactly once.
 */
import { ALT_SCREEN_OFF, ALT_SCREEN_ON, BACKGROUND_QUERY, CLEAR, CURSOR_HIDE, CURSOR_SHOW, FOCUS_OFF, FOCUS_ON, HOME, KITTY_KEYS_OFF, KITTY_KEYS_ON, MOUSE_OFF, MOUSE_ON, PASTE_OFF, PASTE_ON, RESET, TITLE_POP, TITLE_PUSH, windowTitle } from "./ansi.ts";
import { colorDepthOf, setColorDepth, setNoColor } from "./color.ts";
import { signal } from "../../signals/index.ts";
import type { Signal } from "../../signals/index.ts";

/** What `Terminal.enter` writes: the modes on, the kitty keyboard pushed when enabled, and the background query. */
export const enterSequence = (kitty: boolean): string =>
  TITLE_PUSH + ALT_SCREEN_ON + CURSOR_HIDE + PASTE_ON + MOUSE_ON + FOCUS_ON + (kitty ? KITTY_KEYS_ON : "") + CLEAR + HOME + BACKGROUND_QUERY;

/** What `Terminal.leave` writes: the modes off, the kitty keyboard popped when it was pushed. */
export const leaveSequence = (kitty: boolean): string =>
  RESET + FOCUS_OFF + MOUSE_OFF + PASTE_OFF + CURSOR_SHOW + (kitty ? KITTY_KEYS_OFF : "") + ALT_SCREEN_OFF + TITLE_POP;

export class Terminal {
  cols: number;
  rows: number;
  entered: boolean;
  inputListeners: ((chunk: Uint8Array) => void)[];
  resizeListeners: (() => void)[];
  /** Whether the terminal has the focus, as its focus reports say: 1, 0, or -1 before the first report (a terminal that sends none). */
  focused: number;
  focusListeners: ((focused: boolean) => void)[];
  /** The terminal's background colour from its OSC 11 answer, `#rrggbb`, "" until it answers (or when it never does). */
  background: Signal<string>;
  /** Whether this terminal may turn the kitty keyboard protocol on; `LIGHT_KITTY_KEYS=0` also turns it off. */
  kittyKeys: boolean;
  /** Whether the protocol was pushed on enter, so leave pops it. */
  kittyOn: boolean;

  constructor(kittyKeys: boolean = true) {
    this.cols = 80;
    this.rows = 24;
    this.entered = false;
    this.inputListeners = [];
    this.resizeListeners = [];
    this.focused = -1;
    this.focusListeners = [];
    this.background = signal("");
    this.kittyKeys = kittyKeys;
    this.kittyOn = false;
  }

  /** Keep the terminal's OSC 11 answer, `#rrggbb`. */
  setBackground(hex: string) {
    this.background.value = hex;
  }

  get isTTY() {
    return process.stdout.isTTY === true && process.stdin.isTTY === true;
  }

  readSize() {
    const c = process.stdout.columns;
    const r = process.stdout.rows;
    this.cols = typeof c === "number" && c > 0 ? c : 80;
    this.rows = typeof r === "number" && r > 0 ? r : 24;
  }

  /**
   * Hear every chunk the terminal sends; a Buffer is a Uint8Array, and the
   * narrower type keeps a listener callable from a program compiled natively.
   */
  onInput(fn: (chunk: Uint8Array) => void) {
    this.inputListeners.push(fn);
  }

  onResize(fn: () => void) {
    this.resizeListeners.push(fn);
  }

  onFocusChange(fn: (focused: boolean) => void) {
    this.focusListeners.push(fn);
  }

  /** A focus report from the terminal: kept in `focused`, then told to every listener. */
  reportFocus(focused: boolean) {
    this.focused = focused ? 1 : 0;
    for (const fn of this.focusListeners.slice()) fn(focused);
  }

  write(s: string) {
    if (s.length > 0) process.stdout.write(s);
  }

  /**
   * Name the terminal's window and tab `text` while the program runs; the
   * title the terminal had comes back when the program leaves.
   */
  title(text: string) {
    if (this.entered) this.write(windowTitle(text));
  }

  enter() {
    if (this.entered) return;
    this.entered = true;
    this.readSize();
    setColorDepth(colorDepthOf(process.env["COLORTERM"] ?? "", process.env["TERM"] ?? "", process.env["TERM_PROGRAM"] ?? "", process.env["LIGHT_COLORS"] ?? ""));
    setNoColor((process.env["NO_COLOR"] ?? "").length > 0);
    this.kittyOn = this.kittyKeys && (process.env["LIGHT_KITTY_KEYS"] ?? "") !== "0";
    this.write(enterSequence(this.kittyOn));
    if (process.stdin.isTTY === true) process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", (chunk: Uint8Array) => {
      for (const fn of this.inputListeners.slice()) fn(chunk);
    });
    process.on("SIGWINCH", () => {
      this.readSize();
      for (const fn of this.resizeListeners.slice()) fn();
    });
    process.on("exit", () => {
      this.leave();
    });
    process.on("SIGTERM", () => {
      this.leave();
      process.exit(143);
    });
    process.on("SIGINT", () => {
      this.leave();
      process.exit(130);
    });
  }

  leave() {
    if (!this.entered) return;
    this.entered = false;
    this.write(leaveSequence(this.kittyOn));
    this.kittyOn = false;
    if (process.stdin.isTTY === true) process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}
