/**
 * @file A tree: an expandable hierarchy with a keyboard cursor, drawn as windowed lines. A source
 * answers the roots and, lazily, the children of the folders that are open; the visible rows are
 * flattened with an explicit stack and cached until the open set, the source or a refresh changes.
 * The keys move, collapse and expand, toggle with Space, activate with Enter and type ahead; a press
 * on a folder's marker toggles it and a press elsewhere moves the cursor.
 */
import { View, define, html } from "@lightstart/light/native/tui";
import type { CustomEvent, KeyEvent, Prop } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { Line, LinePress, LineSource, LineView } from "./line-view.ts";
import { Typeahead, firstEnabled, stepIndex } from "./navigation.ts";
import { palette } from "./palette.ts";

/** A node of a tree: its id, its label and detail, a mark and its color, its label's color and weight, and whether it may have children. */
export class TreeNode {
  id: string;
  label: string;
  detail: string;
  mark: string;
  markFg: string;
  fg: string;
  bold: boolean;
  dim: boolean;
  folder: boolean;
  enabled: boolean;

  constructor(id: string, label: string, detail = "") {
    this.id = id;
    this.label = label;
    this.detail = detail;
    this.mark = "";
    this.markFg = "";
    this.fg = "";
    this.bold = false;
    this.dim = false;
    this.folder = false;
    this.enabled = true;
  }
}

/** What a tree reads: its roots, and the children of an id only when a folder is open. */
export abstract class TreeSource {
  abstract roots(): TreeNode[];
  abstract children(id: string): TreeNode[];
}

/** A source over nodes built in memory, with the children kept by their parent's id. */
export class StaticTreeSource extends TreeSource {
  private rootNodes: TreeNode[];
  private kids: Map<string, TreeNode[]>;

  constructor(roots: TreeNode[] = [] as TreeNode[], children: Map<string, TreeNode[]> = new Map<string, TreeNode[]>()) {
    super();
    this.rootNodes = roots;
    this.kids = children;
  }

  roots(): TreeNode[] {
    return this.rootNodes;
  }

  children(id: string): TreeNode[] {
    const kids = this.kids.get(id);
    return kids === undefined ? [] : kids;
  }

  /** Replace the roots, read on the next refresh. */
  setRoots(roots: TreeNode[]): void {
    this.rootNodes = roots;
  }

  /** Replace an id's children, read on the next refresh. */
  setChildren(id: string, children: TreeNode[]): void {
    this.kids.set(id, children);
  }
}

/** One visible row: the node, its depth, whether it is its parent's last child, and its parent's row. */
class TreeRow {
  node: TreeNode;
  depth: number;
  last: boolean;
  parent: number;

  constructor(node: TreeNode, depth: number, last: boolean, parent: number) {
    this.node = node;
    this.depth = depth;
    this.last = last;
    this.parent = parent;
  }
}

/** One level of the flattening stack: the siblings left, and the row and depth they hang from. */
class Frame {
  nodes: TreeNode[];
  at: number;
  parent: number;
  depth: number;

  constructor(nodes: TreeNode[], at: number, parent: number, depth: number) {
    this.nodes = nodes;
    this.at = at;
    this.parent = parent;
    this.depth = depth;
  }
}

/** The flattened rows as a windowed line source for the tree's `LineView`. */
class TreeLines extends LineSource {
  private tree: Tree;

  constructor(tree: Tree) {
    super();
    this.tree = tree;
  }

  count(): number {
    return this.tree.visibleCount();
  }

  line(index: number, _width: number): Line {
    return this.tree.visibleLine(index);
  }
}

export class Tree extends View {
  expanded: Prop<string[]>;
  cursor: Prop<string>;
  guides: Prop<boolean>;

  /** Read by type-ahead; a test sets it so the clock is explicit. */
  clock: (() => number) | null;
  /** A press away from a folder's marker also activates the row (a panel's rows: Enter follows a press). */
  activateOnPress: boolean;
  onToggle: ((id: string, open: boolean) => void) | null;
  onHighlight: ((id: string) => void) | null;
  onActivate: ((id: string) => void) | null;

  source: TreeSource;
  private flat: TreeRow[];
  private open: Set<string>;
  private revision: number;
  private flatRevision: number;
  private flatExpanded: string[] | null;
  private flatSource: TreeSource | null;
  private typeahead: Typeahead;
  private list: LineView;
  private lines: TreeLines;

  constructor() {
    super();
    this.expanded = this.prop<string[]>("expanded", [] as string[]);
    this.cursor = this.prop<string>("cursor", "");
    this.guides = this.prop<boolean>("guides", false);
    this.clock = null;
    this.activateOnPress = false;
    this.onToggle = null;
    this.onHighlight = null;
    this.onActivate = null;
    this.source = new StaticTreeSource();
    this.flat = [];
    this.open = new Set<string>();
    this.revision = 0;
    this.flatRevision = -1;
    this.flatExpanded = null;
    this.flatSource = null;
    this.typeahead = new Typeahead();
    this.box.flex = 1;
    this.list = new LineView();
    this.lines = new TreeLines(this);
    this.list.setSource(this.lines);
  }

  /** Read the source again, keeping the cursor on its id or on the nearest row above where it was. */
  refresh(): void {
    const old = this.flat;
    const id = this.cursor.value;
    let oldIndex = -1;
    for (let i = 0; i < old.length; i++) if (old[i].node.id === id) oldIndex = i;
    this.revision++;
    this.ensureFlat();
    const found = this.indexOfId(id);
    if (found >= 0) {
      this.cursor.value = id;
      this.list.reveal(found, false);
      this.list.refresh();
      return;
    }
    const at = new Map<string, number>();
    for (let i = 0; i < this.flat.length; i++) at.set(this.flat[i].node.id, i);
    let next = -1;
    for (let i = oldIndex - 1; i >= 0 && next < 0; i--) {
      const seen = at.get(old[i].node.id);
      if (seen !== undefined) next = seen;
    }
    if (next < 0 && this.flat.length > 0) next = 0;
    if (next >= 0) this.cursor.value = this.flat[next].node.id;
    if (next >= 0) this.list.reveal(next, false);
    this.list.refresh();
  }

  /** Replace the source read, read again now. */
  setSource(source: TreeSource): void {
    this.source = source;
    this.refresh();
  }

  /** The line view its rows draw through. */
  listView(): LineView {
    return this.list;
  }

  /** Scroll the rows a page up (-1) or down (1). */
  page(direction: number): void {
    this.list.page(direction);
  }

  /** The open folders. */
  expandedIds(): string[] {
    return this.expanded.value.slice();
  }

  /** Set the open folders, read again now. */
  setExpanded(ids: string[]): void {
    this.expanded.value = ids.slice();
    this.refresh();
  }

  /** Move the cursor to `id`, opening the folders in `path` first; false when it is not a visible row. */
  reveal(id: string, path: string[] = []): boolean {
    if (path.length > 0) {
      const ids = this.expanded.value.slice();
      let added = false;
      for (const p of path)
        if (!ids.includes(p)) {
          ids.push(p);
          added = true;
        }
      if (added) this.expanded.value = ids;
    }
    this.ensureFlat();
    const at = this.indexOfId(id);
    if (at < 0) return false;
    this.moveTo(at);
    return true;
  }

  /** The flattened row count, reading the source if it changed. */
  visibleCount(): number {
    this.ensureFlat();
    return this.flat.length;
  }

  /** The styled line of visible row `index`. */
  visibleLine(index: number): Line {
    this.ensureFlat();
    if (index < 0 || index >= this.flat.length) return new Line();
    return this.rowLine(this.flat[index]);
  }

  private ensureFlat(): void {
    const expanded = this.expanded.value;
    if (this.flatSource === this.source && this.flatExpanded === expanded && this.flatRevision === this.revision) return;
    this.flatSource = this.source;
    this.flatExpanded = expanded;
    this.flatRevision = this.revision;
    this.flatten();
  }

  private flatten(): void {
    const rows: TreeRow[] = [];
    const open = new Set<string>();
    for (const id of this.expanded.value) open.add(id);
    this.open = open;
    const stack: Frame[] = [];
    stack.push(new Frame(this.source.roots(), 0, -1, 0));
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (frame.at >= frame.nodes.length) {
        stack.pop();
        continue;
      }
      const node = frame.nodes[frame.at];
      const last = frame.at === frame.nodes.length - 1;
      const index = rows.length;
      rows.push(new TreeRow(node, frame.depth, last, frame.parent));
      frame.at++;
      if (node.folder && open.has(node.id)) {
        const kids = this.source.children(node.id);
        if (kids.length > 0) stack.push(new Frame(kids, 0, index, frame.depth + 1));
      }
    }
    this.flat = rows;
  }

  private indexOfId(id: string): number {
    if (id.length === 0) return -1;
    for (let i = 0; i < this.flat.length; i++) if (this.flat[i].node.id === id) return i;
    return -1;
  }

  private cursorIndex(): number {
    const at = this.indexOfId(this.cursor.value);
    if (at >= 0) return at;
    return firstEnabled(0, 1, this.flat.length, this.enabledOf());
  }

  private enabledOf(): boolean[] {
    const out: boolean[] = [];
    for (const row of this.flat) out.push(row.node.enabled);
    return out;
  }

  private isExpanded(id: string): boolean {
    return this.open.has(id);
  }

  private moveTo(index: number): void {
    if (index < 0 || index >= this.flat.length) return;
    const id = this.flat[index].node.id;
    this.cursor.value = id;
    this.list.reveal(index, false);
    this.$emit("highlight", id);
    if (this.onHighlight !== null) this.onHighlight(id);
  }

  private setOpen(id: string, open: boolean): void {
    const ids = this.expanded.value.slice();
    const at = ids.indexOf(id);
    if (open && at < 0) ids.push(id);
    else if (!open && at >= 0) ids.splice(at, 1);
    else return;
    this.expanded.value = ids;
    this.ensureFlat();
    const index = this.indexOfId(id);
    if (index >= 0) this.list.reveal(index, false);
    this.$emit("toggle", { id: id, open: open });
    if (this.onToggle !== null) this.onToggle(id, open);
    this.list.refresh();
  }

  /** Handle a key, answering whether it was used. */
  key(e: KeyEvent): boolean {
    this.ensureFlat();
    const rows = this.flat;
    if (rows.length === 0) return false;
    const enabled = this.enabledOf();
    const at = this.cursorIndex();
    const page = Math.max(1, this.list.rows);
    const text = e.typedText();
    if (text === " ") {
      if (at < 0) return false;
      const row = rows[at];
      if (!row.node.folder) return false;
      this.setOpen(row.node.id, !this.isExpanded(row.node.id));
      return true;
    }
    switch (e.key) {
      case "up":
        this.moveTo(stepIndex(at, -1, rows.length, false, enabled));
        return true;
      case "down":
        this.moveTo(stepIndex(at, 1, rows.length, false, enabled));
        return true;
      case "pageup":
        this.moveTo(stepIndex(at, -page, rows.length, false, enabled));
        return true;
      case "pagedown":
        this.moveTo(stepIndex(at, page, rows.length, false, enabled));
        return true;
      case "home":
        this.moveTo(firstEnabled(0, 1, rows.length, enabled));
        return true;
      case "end":
        this.moveTo(firstEnabled(rows.length - 1, -1, rows.length, enabled));
        return true;
      case "left": {
        if (at < 0) return false;
        const row = rows[at];
        if (row.node.folder && this.isExpanded(row.node.id)) {
          this.setOpen(row.node.id, false);
          return true;
        }
        if (row.parent < 0) return false;
        this.moveTo(row.parent);
        return true;
      }
      case "right": {
        if (at < 0) return false;
        const row = rows[at];
        if (!row.node.folder) return false;
        if (!this.isExpanded(row.node.id)) {
          this.setOpen(row.node.id, true);
          return true;
        }
        if (at + 1 < rows.length && rows[at + 1].parent === at) {
          this.moveTo(at + 1);
          return true;
        }
        return false;
      }
      case " ": {
        if (at < 0) return false;
        const row = rows[at];
        if (!row.node.folder) return false;
        this.setOpen(row.node.id, !this.isExpanded(row.node.id));
        return true;
      }
      case "enter": {
        if (at < 0) return false;
        const id = rows[at].node.id;
        this.$emit("activate", id);
        if (this.onActivate !== null) this.onActivate(id);
        return true;
      }
      default:
        break;
    }
    const labels: string[] = [];
    if (text.length > 0) {
      for (const row of rows) labels.push(row.node.label);
      const now = this.clock !== null ? this.clock() : Date.now();
      const found = this.typeahead.type(text, now, at, labels, enabled);
      if (found >= 0) {
        this.moveTo(found);
        return true;
      }
    }
    return false;
  }

  private prefixOf(row: TreeRow): string {
    if (row.depth === 0) return "";
    if (!this.guides.value) return "  ".repeat(row.depth);
    const parts: string[] = [];
    let parent = row.parent;
    while (parent >= 0) {
      const above = this.flat[parent];
      if (above.depth >= 1) parts.push(above.last ? "  " : glyphs.pass);
      parent = above.parent;
    }
    let out = "";
    for (let i = parts.length - 1; i >= 0; i--) out += parts[i];
    out += row.last ? glyphs.lastBranch : glyphs.branch;
    return out;
  }

  private rowLine(row: TreeRow): Line {
    const node = row.node;
    const line = new Line();
    const on = node.id === this.cursor.value;
    if (on) line.bg = palette.selectedBg;
    line.add(this.prefixOf(row), palette.dim);
    const marker = node.folder ? (this.isExpanded(node.id) ? glyphs.expanded : glyphs.collapsed) : " ";
    line.add(marker + " ", palette.dim);
    const label = line.add(node.label, node.fg.length > 0 ? node.fg : node.enabled ? palette.paneText : palette.dim);
    label.bold = node.folder || node.bold;
    label.dim = node.dim;
    if (node.detail.length > 0) {
      line.add("  ", "");
      line.add(node.detail, palette.dim);
    }
    if (node.mark.length > 0) {
      line.add("  ", "");
      line.add(node.mark, node.markFg.length > 0 ? node.markFg : palette.warn);
    }
    line.decor = 2;
    line.tag = node.id;
    return line;
  }

  /** A press on row `index` at `column`: a folder's marker toggles it, elsewhere moves (and with `activateOnPress`, activates). */
  pressAt(index: number, column: number): boolean {
    this.ensureFlat();
    if (index < 0 || index >= this.flat.length) return false;
    const row = this.flat[index];
    const marker = 2 * row.depth;
    if (row.node.folder && column >= marker && column < marker + 1) {
      this.setOpen(row.node.id, !this.isExpanded(row.node.id));
      return true;
    }
    this.moveTo(index);
    if (this.activateOnPress) {
      const id = row.node.id;
      this.$emit("activate", id);
      if (this.onActivate !== null) this.onActivate(id);
    }
    return true;
  }

  private press(e: CustomEvent): void {
    const detail = e.detail;
    if (!(detail instanceof LinePress)) return;
    if (this.pressAt(detail.index, detail.column)) e.consume();
  }

  override render(): unknown {
    return html`<box flex=1 @press=${(e: CustomEvent) => this.press(e)}>${this.list}</box>`;
  }
}

define("tui-tree", Tree);
