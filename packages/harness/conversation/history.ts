// The messages written in a project, for the composer's ↑ and ↓: lightcode's own log of them,
// `<records root>/projects/<id>/history.jsonl`, one {"ts", "session", "text"} object per line,
// appended as each is sent. Every lightcode appends and nothing is rewritten in place; the composer
// reads only the file's tail, a bounded number of lines, when its history loads. Without a records
// root (a test, --ephemeral) the history is this run's only.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";

const FILE = "history.jsonl";

/** How many of the file's newest lines are parsed, and how many bytes at most are read for them. */
const MAX_LINES = 5000;
const TAIL_BYTES = 256 * 1024;

/** The texts of the file's tail, newest first. */
const textsOf = (path: string): string[] => {
  const out: string[] = [];
  let fd = -1;
  try {
    const size = statSync(path).size;
    const length = Math.min(size, TAIL_BYTES);
    if (length <= 0) return out;
    const buffer = Buffer.alloc(length);
    fd = openSync(path, "r");
    readSync(fd, buffer, 0, length, size - length);
    let text = buffer.toString("utf8");
    // A tail may start mid-line: drop its first, partial line.
    if (length < size) {
      const at = text.indexOf("\n");
      text = at >= 0 ? text.slice(at + 1) : "";
    }
    const lines = text.split("\n");
    for (let i = lines.length - 1; i >= 0 && out.length < MAX_LINES; i--) {
      if (lines[i].length === 0) continue;
      try {
        const v = JSON.parse(lines[i]) as { text?: unknown };
        if (typeof v.text === "string" && v.text.length > 0 && (out.length === 0 || out[out.length - 1] !== v.text)) out.push(v.text);
      } catch {
        continue;
      }
    }
  } catch {
    return out;
  } finally {
    if (fd >= 0) closeSync(fd);
  }
  return out;
};

export class PromptHistory {
  /** The project's folder (`<records root>/projects/<id>`), "" to keep it in memory only. */
  readonly dir: string;
  /** What was read and added, newest first, repeats in a row collapsed. */
  private entries: string[] = [];
  private loaded = false;
  /** For a run without a file: what was added. */
  private memory: string[] = [];

  constructor(dir: string) {
    this.dir = dir;
  }

  /** Keep `text`, sent in session `session` (now, at `ts`). */
  add(text: string, session: string, ts: number): void {
    if (text.trim().length === 0) return;
    if (this.dir.length === 0) {
      if (this.memory.length === 0 || this.memory[0] !== text) this.memory.unshift(text);
      return;
    }
    try {
      mkdirSync(this.dir, { recursive: true });
      const v: unknown = { ts, session, text };
      appendFileSync(join(this.dir, FILE), JSON.stringify(v) + "\n");
    } catch {
      return;
    }
    if (this.loaded && (this.entries.length === 0 || this.entries[0] !== text)) this.entries.unshift(text);
  }

  /** The message `index` back (0 the newest); null past the oldest. The file's tail is read on the first ask. */
  at(index: number): string | null {
    if (this.dir.length === 0) return index < this.memory.length ? this.memory[index] : null;
    if (!this.loaded) {
      const path = join(this.dir, FILE);
      this.entries = existsSync(path) ? textsOf(path) : [];
      this.loaded = true;
    }
    return index < this.entries.length ? this.entries[index] : null;
  }
}
