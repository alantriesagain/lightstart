// What JS plugins draw, drawn by the core. A row is `{ bg, runs: [{ text, fg, bg, bold, dim,
// italic, underline, live }] }` or a plain string; a live run ("spinner") is drawn as the spinner's
// current frame, and a band moves it on each tick from the lines it already holds. JsRows is a LineSource over a plugin's `count()` and
// `rows(from, count, width)`: rows are fetched a window at a time and kept until the plugin
// refreshes, so a frame asks JS once for what it shows. JsPanel is a side tab over JsRows, its info
// row and presses from the plugin; JsBand a strip of the status band from the plugin's
// `lines(width)`.
import { Panel } from "../screen/contributions.ts";
import { isRecord, parseJson } from "@lightstart/lib/json.ts";
import { Line, LinePress, LineSource, LineView, Run } from "@lightstart/tui/line-view.ts";
import { Tree, TreeNode, TreeSource } from "@lightstart/tui/tree.ts";
import { type CustomEvent, type KeyEvent, View, html } from "@lightstart/light/native/tui";
import { Bridge, OK } from "@lightstart/plugins/engine.ts";
import { cells } from "../api/values.ts";
import { PANEL_SLOTS, slotOf } from "./slots.ts";
import { renderMarkdown } from "@lightstart/tui-markdown/markdown.ts";
import { palette } from "@lightstart/tui/palette.ts";

/** Rows fetched per call into JS. */
const WINDOW = 64;

/** A panel's functions by slot, in the order `PANEL_SLOTS` names. */
const COUNT = slotOf(PANEL_SLOTS, "count");
const ROWS = slotOf(PANEL_SLOTS, "rows");
const INFO = slotOf(PANEL_SLOTS, "info");
const WIDTH = slotOf(PANEL_SLOTS, "width");
const PRESS = slotOf(PANEL_SLOTS, "press");
const INFO_PRESS = slotOf(PANEL_SLOTS, "infoPress");
const SHOWN = slotOf(PANEL_SLOTS, "shown");
const BADGE = slotOf(PANEL_SLOTS, "badge");
const HIDDEN = slotOf(PANEL_SLOTS, "hidden");
const NODES = slotOf(PANEL_SLOTS, "nodes");
const ACTIVATE = slotOf(PANEL_SLOTS, "activate");
const TOGGLE = slotOf(PANEL_SLOTS, "toggle");
const HIGHLIGHT = slotOf(PANEL_SLOTS, "highlight");
export const PANEL_FNS = PANEL_SLOTS.length;

interface RunFields {
  text?: unknown;
  fg?: unknown;
  bg?: unknown;
  bold?: unknown;
  dim?: unknown;
  italic?: unknown;
  underline?: unknown;
  live?: unknown;
  runs?: unknown;
}

const fieldsOf = (v: unknown): RunFields | null => (isRecord(v) ? (v as RunFields) : null);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** A run from what a plugin wrote; colors the terminal would refuse are dropped. */
export const runOf = (v: unknown): Run => {
  if (typeof v === "string") return new Run(v, "");
  const f = fieldsOf(v);
  const r = new Run(f !== null ? text(f.text) : "", f !== null ? safeColor(text(f.fg)) : "");
  if (f === null) return r;
  r.bg = safeColor(text(f.bg));
  r.bold = f.bold === true;
  r.dim = f.dim === true;
  r.italic = f.italic === true;
  r.underline = f.underline === true;
  r.live = f.live === "spinner" ? "spinner" : "";
  return r;
};

/** The runs of a value that is a run list, else []. */
export const runsOf = (v: unknown): Run[] => {
  const out: Run[] = [];
  if (Array.isArray(v)) for (const r of v as unknown[]) out.push(runOf(r));
  return out;
};

/** A line from a row a plugin wrote: a string, or `{ bg, runs }`. */
export const lineOf = (v: unknown): Line => {
  const l = new Line();
  if (typeof v === "string") {
    l.add(v, "");
    return l;
  }
  const f = fieldsOf(v);
  if (f === null) return l;
  l.bg = safeColor(text(f.bg));
  for (const r of runsOf(f.runs)) l.runs.push(r);
  return l;
};

const COLOR = /^(#[0-9a-fA-F]{6}|[0-9]{1,3}|default|gray|grey|black|red|green|yellow|blue|magenta|cyan|white|bright(black|red|green|yellow|blue|magenta|cyan|white))$/;
const safeColor = (c: string): string => (COLOR.test(c) ? c : "");



export class JsRows extends LineSource {
  readonly runtime: Bridge;
  readonly owner: string;
  readonly countFn: number;
  readonly rowsFn: number;
  private total = -1;
  private from = 0;
  private width = -1;
  private cached: Line[] = [];

  constructor(runtime: Bridge, owner: string, countFn: number, rowsFn: number) {
    super();
    this.runtime = runtime;
    this.owner = owner;
    this.countFn = countFn;
    this.rowsFn = rowsFn;
  }

  /** Forget what was fetched: the plugin's rows changed. */
  invalidate(): void {
    this.total = -1;
    this.cached = [];
  }

  count(): number {
    if (this.total < 0) {
      const r = this.runtime.invoke(this.owner, this.countFn, "[]");
      const n = r.status === OK ? parseJson(r.text) : 0;
      this.total = typeof n === "number" && n > 0 ? Math.floor(n) : 0;
    }
    return this.total;
  }

  line(index: number, width: number): Line {
    if (width !== this.width || index < this.from || index >= this.from + this.cached.length) {
      this.width = width;
      this.from = index;
      this.cached = [];
      const r = this.runtime.invoke(this.owner, this.rowsFn, JSON.stringify([index, WINDOW, width]));
      const rows = r.status === OK ? parseJson(r.text) : null;
      if (Array.isArray(rows)) for (const row of rows as unknown[]) this.cached.push(lineOf(row));
    }
    const at = index - this.from;
    return at < this.cached.length ? this.cached[at] : new Line();
  }
}

/** A text a plugin shows in the code column, rendered as the chat renders markdown, at the width the view has. */
export class MarkdownRows extends LineSource {
  readonly text: string;
  private width = -1;
  private lines: Line[] = [];

  constructor(text: string) {
    super();
    this.text = text;
  }

  override prepare(width: number): void {
    if (width === this.width) return;
    this.width = width;
    this.lines = renderMarkdown(this.text.replace(/\s+$/, ""), Math.max(1, width - 1), [new Run(" ", "")], palette.messageFg);
  }

  count(): number {
    return this.lines.length;
  }

  line(index: number, width: number): Line {
    this.prepare(width);
    return index >= 0 && index < this.lines.length ? this.lines[index] : new Line();
  }
}

interface NodeFields {
  id?: unknown;
  label?: unknown;
  detail?: unknown;
  mark?: unknown;
  markFg?: unknown;
  fg?: unknown;
  bold?: unknown;
  dim?: unknown;
  folder?: unknown;
  open?: unknown;
  enabled?: unknown;
}

/** A node a plugin wrote, or null when it has no id (it cannot be named or found again). */
const nodeOf = (v: unknown): TreeNode | null => {
  if (!isRecord(v)) return null;
  const f = v as NodeFields;
  const id = text(f.id);
  if (id.length === 0) return null;
  const node = new TreeNode(id, text(f.label), text(f.detail));
  node.mark = text(f.mark);
  node.markFg = safeColor(text(f.markFg));
  node.fg = safeColor(text(f.fg));
  node.bold = f.bold === true;
  node.dim = f.dim === true;
  node.folder = f.folder === true;
  node.enabled = f.enabled !== false;
  return node;
};

/** A tree a plugin answers: the roots and, lazily, a folder's children, kept until the panel refreshes. */
export class JsTreeSource extends TreeSource {
  readonly runtime: Bridge;
  readonly owner: string;
  readonly nodesFn: number;
  private cached = new Map<string, TreeNode[]>();
  private opened = new Set<string>();

  constructor(runtime: Bridge, owner: string, nodesFn: number) {
    super();
    this.runtime = runtime;
    this.owner = owner;
    this.nodesFn = nodesFn;
  }

  /** Forget the nodes: the plugin's tree changed. */
  reset(): void {
    this.cached = new Map<string, TreeNode[]>();
    this.opened = new Set<string>();
  }

  /** The ids the plugin marked open since the last call. */
  takeOpen(): string[] {
    const out: string[] = [];
    for (const id of this.opened) out.push(id);
    this.opened = new Set<string>();
    return out;
  }

  roots(): TreeNode[] {
    return this.read("");
  }

  children(id: string): TreeNode[] {
    return this.read(id);
  }

  private read(parent: string): TreeNode[] {
    const hit = this.cached.get(parent);
    if (hit !== undefined) return hit;
    const out: TreeNode[] = [];
    const r = this.runtime.invoke(this.owner, this.nodesFn, JSON.stringify([parent]));
    const v = r.status === OK ? parseJson(r.text) : null;
    if (Array.isArray(v))
      for (const item of v as unknown[]) {
        const node = nodeOf(item);
        if (node === null) continue;
        out.push(node);
        const open = isRecord(item) && (item as NodeFields).open === true;
        if (open) this.opened.add(node.id);
      }
    this.cached.set(parent, out);
    return out;
  }
}

/** A tree panel's rows as the shape a row panel's `rows` have, for tests and the core's refresh. */
export class TreeRows {
  readonly tree: Tree;

  constructor(tree: Tree) {
    this.tree = tree;
  }

  invalidate(): void {}

  count(): number {
    return this.tree.visibleCount();
  }

  line(index: number, _width: number): Line {
    return this.tree.visibleLine(index);
  }
}

/** A side tab a JS plugin draws: its rows, or the core's tree of its nodes. */
export class JsPanel extends Panel {
  readonly runtime: Bridge;
  readonly rows: JsRows | TreeRows;
  readonly tree: Tree | null;
  readonly source: JsTreeSource | null;
  readonly infoFn: number;
  readonly widthFn: number;
  readonly pressFn: number;
  readonly infoPressFn: number;
  readonly shownFn: number;
  readonly badgeFn: number;
  readonly hiddenFn: number;
  private readonly activateFn: number;
  private readonly toggleFn: number;
  private readonly highlightFn: number;

  constructor(runtime: Bridge, owner: string, id: string, title: string, order: number, fns: number[], guides = false) {
    super(id, title, order);
    this.runtime = runtime;
    this.infoFn = fns[INFO];
    this.widthFn = fns[WIDTH];
    this.pressFn = fns[PRESS];
    this.infoPressFn = fns[INFO_PRESS];
    this.shownFn = fns[SHOWN];
    this.badgeFn = fns[BADGE];
    this.hiddenFn = fns[HIDDEN];
    this.activateFn = fns[ACTIVATE];
    this.toggleFn = fns[TOGGLE];
    this.highlightFn = fns[HIGHLIGHT];
    const nodesFn = fns[NODES];
    if (nodesFn >= 0) {
      const tree = new Tree();
      const source = new JsTreeSource(runtime, owner, nodesFn);
      this.tree = tree;
      this.source = source;
      this.rows = new TreeRows(tree);
      this.view = tree.listView();
      tree.guides.value = guides;
      tree.activateOnPress = true;
      tree.onActivate = (row: string) => {
        if (this.activateFn >= 0) runtime.invoke(this.owner, this.activateFn, JSON.stringify([row]));
      };
      tree.onToggle = (row: string, open: boolean) => {
        if (this.toggleFn >= 0) runtime.invoke(this.owner, this.toggleFn, JSON.stringify([row, open]));
      };
      tree.onHighlight = (row: string) => {
        if (this.highlightFn >= 0) runtime.invoke(this.owner, this.highlightFn, JSON.stringify([row]));
      };
      tree.setSource(source);
      this.refresh();
    } else {
      this.tree = null;
      this.source = null;
      this.rows = new JsRows(runtime, owner, fns[COUNT], fns[ROWS]);
      this.view.setSource(this.rows);
    }
  }

  /** Handle a key in the tree's scope; false when the panel is rows or the tree did not take it. */
  key(e: KeyEvent): boolean {
    return this.tree !== null ? this.tree.key(e) : false;
  }

  /** The id the tree's cursor is on ("" for rows). */
  cursor(): string {
    return this.tree !== null ? this.tree.cursor.value : "";
  }

  /** The tree's open folders (none for rows). */
  expanded(): string[] {
    return this.tree !== null ? this.tree.expandedIds() : [];
  }

  /** Open exactly `ids` in the tree (nothing for rows). */
  setExpanded(ids: string[]): void {
    if (this.tree === null) return;
    this.tree.setExpanded(ids);
    this.refresh();
  }

  /** Draw the tree's branch guides (nothing for rows). */
  setGuides(on: boolean): void {
    if (this.tree === null) return;
    this.tree.guides.value = on;
    this.tree.refresh();
    this.view.refresh();
  }

  /** Move the tree's cursor to `id`, opening the folders in `path` first (for rows, scroll to `id` as an index). */
  reveal(id: string, path: string[]): void {
    if (this.tree !== null) {
      this.tree.reveal(id, path);
      return;
    }
    const at = Number(id);
    this.view.reveal(Number.isFinite(at) ? Math.max(0, at) : 0, false);
  }

  override press(index: number, column: number): void {
    if (this.tree !== null) {
      this.tree.pressAt(index, column);
      return;
    }
    if (this.pressFn >= 0) this.runtime.invoke(this.owner, this.pressFn, JSON.stringify([index, column]));
  }

  refresh(): void {
    if (this.tree !== null && this.source !== null) {
      this.source.reset();
      this.syncOpen();
      this.touch();
      this.view.refresh();
      return;
    }
    this.rows.invalidate();
    this.touch();
    this.view.refresh();
  }

  /** Open the folders the plugin marked open, until the tree is stable (a child may open too). */
  private syncOpen(): void {
    const tree = this.tree;
    const source = this.source;
    if (tree === null || source === null) return;
    for (let pass = 0; pass < 8; pass++) {
      tree.refresh();
      const wanted = source.takeOpen();
      if (wanted.length === 0) break;
      const ids = tree.expanded.value.slice();
      let added = false;
      for (const id of wanted)
        if (!ids.includes(id)) {
          ids.push(id);
          added = true;
        }
      if (!added) break;
      tree.expanded.value = ids;
    }
  }

  override info(): Run[] {
    this.version.value;
    if (this.infoFn < 0) return [];
    const r = this.runtime.invoke(this.owner, this.infoFn, "[]");
    return r.status === OK ? runsOf(parseJson(r.text)) : [];
  }

  override infoPress(x: number): void {
    if (this.infoPressFn >= 0) this.runtime.invoke(this.owner, this.infoPressFn, JSON.stringify([x]));
  }

  override width(cols: number): number {
    if (this.widthFn < 0) return super.width(cols);
    const r = this.runtime.invoke(this.owner, this.widthFn, JSON.stringify([cols]));
    return cells(r.status === OK ? parseJson(r.text) : null, super.width(cols));
  }

  override shown(): void {
    if (this.shownFn >= 0) this.runtime.invoke(this.owner, this.shownFn, "[]");
  }

  override hidden(): void {
    if (this.hiddenFn >= 0) this.runtime.invoke(this.owner, this.hiddenFn, "[]");
  }

  override badge(): Run[] {
    this.version.value;
    if (this.badgeFn < 0) return [];
    const r = this.runtime.invoke(this.owner, this.badgeFn, "[]");
    return r.status === OK ? runsOf(parseJson(r.text)) : [];
  }
}

/** A strip of the status band a JS plugin draws. */
export class JsBand extends View {
  readonly runtime: Bridge;
  readonly id: string;
  readonly owner: string;
  readonly linesFn: number;
  readonly pressFn: number;
  /** The plugin's lines, fetched at the width the view measured and kept until a refresh. */
  readonly rows: JsLines;
  /** Every line, no window and no bar, as tall as the lines; a live run (the spinner) moves on each tick without asking the plugin again. */
  readonly view = new LineView();

  constructor(runtime: Bridge, id: string, owner: string, linesFn: number, pressFn: number) {
    super();
    this.box.flex = 1;
    this.runtime = runtime;
    this.id = id;
    this.owner = owner;
    this.linesFn = linesFn;
    this.pressFn = pressFn;
    this.rows = new JsLines(runtime, owner, linesFn);
    this.view.fit = true;
    this.view.setSource(this.rows);
  }

  /** Fetch the plugin's lines again on the next frame (they changed). */
  refresh(): void {
    this.rows.invalidate();
    this.view.refresh();
  }

  /** The strip's lines at `width` cells, fetched from the plugin. */
  lines(width: number): Line[] {
    return this.rows.fetch(width);
  }

  /** A press at `row`, column `x` of the strip. */
  pressAt(row: number, x: number): void {
    if (this.pressFn >= 0) this.runtime.invoke(this.owner, this.pressFn, JSON.stringify([row, x]));
  }

  override render(): unknown {
    return html`<div @press=${(e: CustomEvent) => {
      const press = e.detail;
      if (press instanceof LinePress) this.pressAt(press.index, press.column);
    }}>${this.view}</div>`;
  }
}

/** A strip's lines as the plugin draws them, fetched at a width and kept until the strip refreshes. */
class JsLines extends LineSource {
  readonly runtime: Bridge;
  readonly owner: string;
  readonly linesFn: number;
  private cached: Line[] | null = null;
  private width = -1;

  constructor(runtime: Bridge, owner: string, linesFn: number) {
    super();
    this.runtime = runtime;
    this.owner = owner;
    this.linesFn = linesFn;
  }

  /** Forget the lines: the plugin's changed. */
  invalidate(): void {
    this.cached = null;
  }

  /** The lines at `width` cells, fetched from the plugin and kept. */
  fetch(width: number): Line[] {
    const out: Line[] = [];
    const r = this.runtime.invoke(this.owner, this.linesFn, JSON.stringify([width]));
    const rows = r.status === OK ? parseJson(r.text) : null;
    if (Array.isArray(rows)) for (const row of rows as unknown[]) out.push(lineOf(row));
    this.cached = out;
    this.width = width;
    return out;
  }

  override prepare(width: number): void {
    const w = width > 0 ? width : 80;
    if (this.cached !== null && this.width === w) return;
    this.fetch(w);
  }

  count(): number {
    const c = this.cached;
    return c !== null ? c.length : 0;
  }

  line(index: number, _width: number): Line {
    const c = this.cached;
    return c !== null && index < c.length ? c[index] : new Line();
  }

  /** The first line holding a live run (the spinner), or the count. */
  override liveFrom(): number {
    const c = this.cached;
    if (c === null) return 0;
    for (let i = 0; i < c.length; i++) if (c[i].runs.some((run) => run.live.length > 0)) return i;
    return c.length;
  }
}
