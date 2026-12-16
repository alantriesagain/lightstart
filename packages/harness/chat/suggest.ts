// Completion in the composer: the `@token` being typed and the folder's paths that match it (a name
// that starts with it first, then one that contains it, then any path holding its letters in
// order), a command's name or its argument's values (commands/Command.onComplete), and the strip
// above the composer that lists them, the highlighted one taken with Tab (and Enter, for a
// command's).
import { palette } from "@lightstart/tui/palette.ts";
import { Suggestion } from "@lightstart/kernel/commands.ts";
import { KeyEvent, View, graphemes, html, signal } from "@lightstart/light/native/tui";
import { Select, SelectItem } from "@lightstart/tui/select.ts";

export class AtToken {
  /** Grapheme index of the "@" in the line. */
  start: number;
  query: string;

  constructor(start: number, query: string) {
    this.start = start;
    this.query = query;
  }
}

/** The `@token` ending at the caret (`col` in graphemes), or null. */
export const atToken = (line: string, col: number): AtToken | null => {
  const gs = graphemes(line);
  let i = Math.min(col, gs.length) - 1;
  let query = "";
  while (i >= 0) {
    const g = gs[i];
    if (g === "@") {
      if (i > 0 && gs[i - 1] !== " ") return null;
      return new AtToken(i, query);
    }
    if (g === " " || g === "\t") return null;
    query = g + query;
    i--;
  }
  return null;
};

const subsequence = (text: string, query: string): boolean => {
  let at = 0;
  for (const ch of text) {
    if (at < query.length && ch === query.charAt(at)) at++;
  }
  return at === query.length;
};

class Scored {
  path: string;
  score: number;

  constructor(path: string, score: number) {
    this.path = path;
    this.score = score;
  }
}

/** Whether `a` comes before `b`: a better score, then a shorter path, then the path's order. */
const before = (a: Scored, b: Scored): boolean => (a.score !== b.score ? a.score > b.score : a.path.length !== b.path.length ? a.path.length < b.path.length : a.path < b.path);

/** Up to `max` paths matching `query`, best first, keeping only the best `max` as it walks. */
export const matchPaths = (paths: string[], query: string, max: number): string[] => {
  const q = query.toLowerCase();
  const best: Scored[] = [];
  for (const p of paths) {
    const lower = p.toLowerCase();
    const name = lower.slice(lower.lastIndexOf("/") + 1);
    let score = -1;
    if (q.length === 0) score = 1;
    else if (name.startsWith(q)) score = 4;
    else if (lower.startsWith(q)) score = 3;
    else if (lower.includes(q)) score = 2;
    else if (subsequence(lower, q)) score = 1;
    if (score < 0) continue;
    const item = new Scored(p, score);
    let at = 0;
    while (at < best.length && before(best[at], item)) at++;
    best.splice(at, 0, item);
    if (best.length > max) best.pop();
  }
  const out: string[] = [];
  for (const s of best) out.push(s.path);
  return out;
};

/** The most rows the strip shows (typing narrows the rest). */
const STRIP_ROWS = 8;

export class SuggestStrip extends View {
  readonly items = signal<Suggestion[]>([]);
  /** What the strip's first line says to do with the row taken. */
  readonly hint = signal("");
  /** The rows themselves: light's Select, fed the ranked matches with its own filter off. */
  private readonly select = new Select();

  constructor() {
    super();
    this.select.mode.value = "list";
    this.select.rows.value = STRIP_ROWS;
    this.select.filtering.value = false;
  }

  get visible(): boolean {
    return this.items.peek().length > 0;
  }

  /** Show `items`, `hint` under them; the composer's text is what narrowed them already. */
  show(items: Suggestion[], hint: string): void {
    const rows: SelectItem[] = [];
    for (const s of items) rows.push(new SelectItem(s.value, s.label, s.detail));
    this.items.value = rows.length > 0 ? items : [];
    this.hint.value = hint;
    this.select.items.value = rows;
    const at = this.select.cursor.peek();
    this.select.cursor.value = rows.length === 0 ? -1 : at >= 0 && at < rows.length ? at : 0;
  }

  hide(): void {
    if (this.items.peek().length > 0) this.items.value = [];
    this.hint.value = "";
    this.select.items.value = [];
    this.select.cursor.value = -1;
  }

  move(delta: number): void {
    if (!this.visible) return;
    this.select.key(new KeyEvent(delta < 0 ? "up" : "down", "", false, false, false));
  }

  current(): Suggestion | null {
    const items = this.items.peek();
    const at = this.select.cursor.peek();
    return at >= 0 && at < items.length ? items[at] : null;
  }

  override render(): unknown {
    if (this.items.value.length === 0) return html``;
    const hint = this.hint.value;
    return html`<div>${this.select}${hint.length > 0 ? html`<box><text fg=${palette.dim}>${hint}</text></box>` : null}</div>`;
  }
}
