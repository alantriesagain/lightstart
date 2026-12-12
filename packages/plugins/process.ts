/**
 * @file A long-running process a plugin started (api.process.spawn), an agent's CLI above all: its
 * output reaches the plugin as lines, in batches (a sixtieth of a second's worth, so a stream of
 * many small messages is one call), its input takes the lines the plugin writes, and it ends when
 * the plugin stops or kills it, or when the plugins load again. It starts without Claude Code's
 * own variables (CLAUDECODE, CLAUDE_CODE_ENTRYPOINT), so a plugin run from inside Claude Code
 * starts its tools as a fresh shell would.
 *
 * Its input closing early (it exited) is reported by the exit, not as an error.
 *
 * A batch crosses to the plugin as one JSON array, and a string grown past about 4 MiB makes
 * scriptc's runtime move a run that spans two mappings into an unmapped page (SIGSEGV; probe
 * p-an-json-big-string). Every delivery is therefore kept under `CAP` bytes of JSON, split in
 * order; a line too large for that has its long values, or failing JSON its tail, cut with a mark
 * saying how many characters went.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { errorMessage } from "@lightstart/lib/json.ts";
import { LineSplitter } from "@lightstart/lib/ndjson.ts";

const BATCH_MS = 16;
/** Lines held for the next batch; past it the oldest are dropped and the plugin is told. */
const PENDING_MAX = 2048;
/** A delivery's JSON array stays under this; well below the runtime's ~4 MiB string crash. */
const CAP = 2 * 1024 * 1024;
/** A JSON string value past this in an oversized line is replaced by a cut mark. */
const VALUE_MAX = 64 * 1024;
/** Room kept for a cut mark inside `CAP`. */
const MARK_ROOM = 64;

/** How many characters `JSON.stringify` writes for `text`, without building the string. */
function jsonLength(text: string): number {
  let n = 2;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 2;
        i++;
        continue;
      }
    }
    if (c === 0x22 || c === 0x5c) n += 2;
    else if (c < 0x20) n += c === 0x08 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d ? 2 : 6;
    else if (c >= 0xd800 && c <= 0xdfff) n += 6;
    else n += 1;
  }
  return n;
}

/** The mark a cut leaves: how many characters went. */
function cutMark(count: number): string {
  return "[light cut " + String(count) + " characters]";
}

/** How many characters `JSON.stringify` writes for one parsed JSON value. */
function valueLength(value: unknown): number {
  if (typeof value === "string") return jsonLength(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value).length;
  if (value === null) return 4;
  if (Array.isArray(value)) {
    let n = 2;
    for (let i = 0; i < value.length; i++) n += (i > 0 ? 1 : 0) + valueLength(value[i]);
    return n;
  }
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source);
    let n = 2;
    for (let i = 0; i < keys.length; i++) {
      n += (i > 0 ? 1 : 0) + jsonLength(keys[i]) + 1 + valueLength(source[keys[i]]);
    }
    return n;
  }
  return 0;
}

/** `value` with every string past `VALUE_MAX` replaced by a cut mark. */
function cutValues(value: unknown): unknown {
  if (typeof value === "string") return value.length > VALUE_MAX ? cutMark(value.length) : value;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) out.push(cutValues(item));
    return out;
  }
  if (typeof value === "object" && value !== null) {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source)) out[key] = cutValues(source[key]);
    return out;
  }
  return value;
}

/** `text` cut to `budget` characters of JSON, with the mark at its end. */
function cutText(text: string): string {
  const budget = CAP - 2 - MARK_ROOM;
  let used = 0;
  let end = 0;
  while (end < text.length) {
    const c = text.charCodeAt(end);
    let w = 1;
    let step = 1;
    if (c >= 0xd800 && c <= 0xdbff && end + 1 < text.length) {
      const d = text.charCodeAt(end + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        w = 2;
        step = 2;
      }
    }
    if (w === 1) {
      if (c === 0x22 || c === 0x5c) w = 2;
      else if (c < 0x20) w = c === 0x08 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d ? 2 : 6;
      else if (c >= 0xd800 && c <= 0xdfff) w = 6;
    }
    if (used + w > budget) break;
    used += w;
    end += step;
  }
  return text.slice(0, end) + cutMark(text.length - end);
}

/** `line` made safe to hand over: a JSON line loses its long strings, else it is cut. */
function fitLine(line: string): string {
  if (line.length <= CAP && jsonLength(line) <= CAP - 2) return line;
  try {
    const parsed: unknown = JSON.parse(line);
    const cut = cutValues(parsed);
    if (valueLength(cut) <= CAP - 2) return JSON.stringify(cut);
  } catch {
    return cutText(line);
  }
  return cutText(line);
}

export class PluginProcess {
  /** Its handle in the plugin, and the plugin that started it. */
  readonly id: number;
  readonly owner: string;
  /** Called with a batch of output lines, with the exit code (-1 when it did not start or was killed), with what it wrote to stderr. */
  onLines: ((lines: string[]) => void) | null = null;
  onExit: ((code: number) => void) | null = null;
  onError: ((text: string) => void) | null = null;
  private child: ChildProcess | null = null;
  private readonly splitter = new LineSplitter();
  private pending: string[] = [];
  private flushQueued = false;
  private ended = false;
  private dropped = false;
  /** Lines written before it started (a process whose start waits on something, such as a device's ssh): sent once it does. */
  private early: string[] = [];

  constructor(id: number, owner: string) {
    this.id = id;
    this.owner = owner;
  }

  /** Whether it runs. */
  get alive(): boolean {
    return this.child !== null && !this.ended;
  }

  /** Start `command` (its program, then its arguments) in `cwd`; "" or why it could not. */
  start(command: string[], cwd: string): string {
    if (command.length === 0) return "no command";
    let child: ChildProcess;
    try {
      const args = ["-u", "CLAUDECODE", "-u", "CLAUDE_CODE_ENTRYPOINT"].concat(command);
      child = cwd.length > 0 ? spawn("env", args, { cwd, stdio: ["pipe", "pipe", "pipe"] }) : spawn("env", args, { stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      return errorMessage(err, "cannot start ") + command[0];
    }
    this.child = child;
    child.stdout!.on("data", (chunk: Buffer) => {
      for (const line of this.splitter.push(chunk)) this.queue(line);
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      const fn = this.onError;
      if (fn !== null) fn(chunk.toString("utf8"));
    });
    child.on("error", (err: Error) => {
      const fn = this.onError;
      if (fn !== null) fn(err.message);
      this.finish(-1);
    });
    child.on("exit", (code: number | null) => this.finish(code === null ? -1 : code));
    child.stdin!.on("error", (_e: Error) => {});
    const early = this.early;
    this.early = [];
    for (const line of early) child.stdin!.write(line + "\n");
    return "";
  }

  /** The process is over: its last lines, then one exit, once. */
  private finish(code: number): void {
    if (this.ended) return;
    for (const line of this.splitter.flush()) this.queue(line);
    this.flush();
    this.ended = true;
    const fn = this.onExit;
    if (fn !== null) fn(code);
  }

  private queue(line: string): void {
    if (this.ended) return;
    if (this.pending.length >= PENDING_MAX) {
      if (!this.dropped) {
        this.dropped = true;
        const fn = this.onError;
        if (fn !== null) fn("plugins: " + String(PENDING_MAX) + " lines waiting; output dropped");
      }
      return;
    }
    this.pending.push(line);
    if (this.flushQueued) return;
    this.flushQueued = true;
    setTimeout(() => this.flush(), BATCH_MS).unref();
  }

  private flush(): void {
    this.flushQueued = false;
    if (this.pending.length === 0) return;
    const batch = this.pending;
    this.pending = [];
    const fn = this.onLines;
    if (fn === null) return;
    let group: string[] = [];
    let size = 2;
    for (const raw of batch) {
      const line = fitLine(raw);
      const width = jsonLength(line);
      if (group.length > 0 && size + 1 + width > CAP) {
        fn(group);
        group = [];
        size = 2;
      }
      size += (group.length > 0 ? 1 : 0) + width;
      group.push(line);
    }
    if (group.length > 0) fn(group);
  }

  /** Write `line` and a newline to its input; before it has started, the line waits and goes first once it does. */
  write(line: string): void {
    if (this.ended) return;
    const child = this.child;
    if (child === null) {
      this.early.push(line);
      return;
    }
    child.stdin!.write(line + "\n");
  }

  /** Close its input, killing it if it has not ended after `graceMs`. */
  stop(graceMs: number): void {
    const child = this.child;
    if (child === null || this.ended) return;
    child.stdin!.end();
    setTimeout(() => {
      if (!this.ended) child.kill("SIGKILL");
    }, Math.max(0, graceMs)).unref();
  }

  kill(): void {
    const child = this.child;
    if (child !== null && !this.ended) child.kill("SIGKILL");
  }
}
