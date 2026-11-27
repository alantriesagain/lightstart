/**
 * @file A program started in a pseudo-terminal: its argv, environment, working
 * directory and size; non-blocking reads that never wait, writes, resizes,
 * the child's exit status, a signal and close. Over the FFI manifest
 * (native/ffi.json); under node the tests preload native/pty-node.mjs, which
 * runs the child under `script`. No timers live here: the caller polls
 * `read()`, a UI every 10 to 20 ms.
 */

declare function pty_spawn(argv: string, cwd: string, env: string, cols: number, rows: number): bigint;
declare function pty_read(handle: bigint, out: Uint8Array): number;
declare function pty_write(handle: bigint, text: string): number;
declare function pty_resize(handle: bigint, cols: number, rows: number): number;
declare function pty_exited(handle: bigint): number;
declare function pty_exit_code(handle: bigint): number;
declare function pty_eof(handle: bigint): number;
declare function pty_kill(handle: bigint, sig: number): void;
declare function pty_close(handle: bigint): void;

/** How to start the child: its directory, environment, and terminal size. */
export interface PtyOptions {
  /** The child's working directory; the parent's when omitted. */
  cwd?: string;
  /** `name=value` strings, or null for the parent's environment. */
  env?: string[] | null;
  /** The initial terminal width, 80 by default. */
  cols?: number;
  /** The initial terminal height, 24 by default. */
  rows?: number;
}

const READ_SIZE = 65536;
const decoder = new TextDecoder();

const incompleteTail = (bytes: Uint8Array): number => {
  let at = bytes.length - 1;
  let continuations = 0;
  while (at >= 0 && (bytes[at]! & 0xc0) === 0x80 && continuations < 3) {
    at--;
    continuations++;
  }
  if (at < 0) return 0;
  const lead = bytes[at]!;
  let need = 0;
  if (lead < 0x80) need = 1;
  else if ((lead & 0xe0) === 0xc0) need = 2;
  else if ((lead & 0xf0) === 0xe0) need = 3;
  else if ((lead & 0xf8) === 0xf0) need = 4;
  else return 0;
  const have = bytes.length - at;
  return have < need ? have : 0;
};

/** One child in its pseudo-terminal. */
export class Pty {
  private handle: bigint;
  private pending: Uint8Array;
  private ended: boolean;

  private constructor(handle: bigint) {
    this.handle = handle;
    this.pending = new Uint8Array(0);
    this.ended = false;
  }

  /** Start `argv` in a new terminal, or answer null when no terminal could be made. */
  static start(argv: string[], options: PtyOptions = {}): Pty | null {
    if (argv.length === 0 || argv[0] === undefined) return null;
    const env = options.env ?? [];
    const handle = pty_spawn(argv.join("\n"), options.cwd ?? "", env.join("\n"), options.cols ?? 80, options.rows ?? 24);
    if (handle === 0n) return null;
    return new Pty(handle);
  }

  /** What the child wrote since the last call: "" when nothing waits, and the last complete UTF-8 text. */
  read(): string {
    if (this.handle === 0n) return "";
    const buffer = new Uint8Array(READ_SIZE);
    const count = pty_read(this.handle, buffer);
    if (count < 0) {
      this.ended = true;
      const rest = this.pending;
      this.pending = new Uint8Array(0);
      return rest.length === 0 ? "" : decoder.decode(rest);
    }
    if (count === 0) return "";
    const chunk = this.pending.length === 0 ? buffer.subarray(0, count) : (() => {
      const joined = new Uint8Array(this.pending.length + count);
      joined.set(this.pending);
      joined.set(buffer.subarray(0, count), this.pending.length);
      return joined;
    })();
    const keep = incompleteTail(chunk);
    const cut = chunk.length - keep;
    this.pending = keep === 0 ? new Uint8Array(0) : chunk.subarray(cut);
    return cut === 0 ? "" : decoder.decode(chunk.subarray(0, cut));
  }

  /** Write `text` to the child's terminal. */
  write(text: string): void {
    if (this.handle === 0n) return;
    pty_write(this.handle, text);
  }

  /** Set the terminal's size, which also sends the child SIGWINCH; false when it failed. */
  resize(cols: number, rows: number): boolean {
    if (this.handle === 0n) return false;
    return pty_resize(this.handle, cols, rows) === 0;
  }

  /** Whether the child has exited (it is reaped here). */
  exited(): boolean {
    if (this.handle === 0n) return true;
    return pty_exited(this.handle) !== 0;
  }

  /** The child's exit status, 128 plus the signal when it was killed; -1 before it exits. */
  exitCode(): number {
    if (this.handle === 0n) return -1;
    return pty_exit_code(this.handle);
  }

  /** Whether the child closed its side of the terminal, so no more output will come. */
  eof(): boolean {
    return this.ended || (this.handle !== 0n && pty_eof(this.handle) !== 0);
  }

  /** Send `signal` to the child. */
  kill(signal: number): void {
    if (this.handle === 0n) return;
    pty_kill(this.handle, signal);
  }

  /** Close the terminal; the child keeps its side and is not killed. */
  close(): void {
    if (this.handle === 0n) return;
    pty_close(this.handle);
    this.handle = 0n;
  }
}
