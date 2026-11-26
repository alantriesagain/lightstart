/**
 * @lightstart/light/native/tui/terminal: raw-mode setup and teardown. Everything
 * is idempotent so every exit path restores the terminal exactly once.
 */
import { ALT_SCREEN_OFF, ALT_SCREEN_ON, CLEAR, CURSOR_HIDE, CURSOR_SHOW, FOCUS_OFF, FOCUS_ON, HOME, MOUSE_OFF, MOUSE_ON, PASTE_OFF, PASTE_ON, RESET, TITLE_POP, TITLE_PUSH, windowTitle } from "./ansi.ts";
import { colorDepthOf, setColorDepth } from "./color.ts";

export class Terminal {
  cols: number;
  rows: number;
  entered: boolean;
  inputListeners: ((chunk: Uint8Array) => void)[];
  resizeListeners: (() => void)[];
  /** Whether the terminal has the focus, as its focus reports say: 1, 0, or -1 before the first report (a terminal that sends none). */
  focused: number;
  focusListeners: ((focused: boolean) => void)[];

  constructor() {
    this.cols = 80;
    this.rows = 24;
    this.entered = false;
    this.inputListeners = [];
    this.resizeListeners = [];
    this.focused = -1;
    this.focusListeners = [];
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
    this.write(TITLE_PUSH + ALT_SCREEN_ON + CURSOR_HIDE + PASTE_ON + MOUSE_ON + FOCUS_ON + CLEAR + HOME);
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
    this.write(RESET + FOCUS_OFF + MOUSE_OFF + PASTE_OFF + CURSOR_SHOW + ALT_SCREEN_OFF + TITLE_POP);
    if (process.stdin.isTTY === true) process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}
