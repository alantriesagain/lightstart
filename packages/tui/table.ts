/**
 * @file A table: a header row and rows of cells, laid out in columns with clipped cells, drawn
 * through a windowed `LineView`. The keys move the selected row, Enter activates it, a press selects
 * a row and a second press activates it, and rows can be sorted by a column. `layoutTable` answers
 * the column widths and `tableRows` the styled lines, for an app that draws them itself.
 */
import { View, define, html, stringWidth } from "@lightstart/light/native/tui";
import type { CustomEvent, KeyEvent, Prop } from "@lightstart/light/native/tui";
import { Line, LinePress, LineSource, LineView } from "./line-view.ts";
import { palette } from "./palette.ts";
import { clipText } from "./text.ts";

/** One column: its title, its width in cells or a share under one of the space left, its minimum, its alignment and its cells' color. */
export class TableColumn {
  title: string;
  width: number;
  min: number;
  align: string;
  fg: string;

  constructor(title: string, width = 0, min = 0, align = "left", fg = "") {
    this.title = title;
    this.width = width;
    this.min = min;
    this.align = align;
    this.fg = fg;
  }
}

/** One row: its id, its cells as text, and its optional color, dim and bold. */
export class TableRow {
  id: string;
  cells: string[];
  fg: string;
  dim: boolean;
  bold: boolean;

  constructor(id: string, cells: string[] = [] as string[], fg = "", dim = false, bold = false) {
    this.id = id;
    this.cells = cells;
    this.fg = fg;
    this.dim = dim;
    this.bold = bold;
  }
}

/** The column widths of a table laid out in a width. */
export class TableLayout {
  widths: number[];

  constructor(widths: number[] = [] as number[]) {
    this.widths = widths;
  }
}

const gap = 2;

const weightOf = (column: TableColumn): number => (column.width > 0 && column.width < 1 ? column.width : 1);

const cellText = (text: string, width: number, align: string): string => {
  if (width <= 0) return "";
  const clipped = clipText(text, width);
  const pad = width - stringWidth(clipped);
  if (pad <= 0) return clipped;
  return align === "right" ? " ".repeat(pad) + clipped : clipped + " ".repeat(pad);
};

const headerLine = (columns: TableColumn[], widths: number[]): Line => {
  const line = new Line();
  for (let i = 0; i < columns.length; i++) {
    if (i > 0) line.add(" ".repeat(gap), "");
    const column = columns[i];
    const run = line.add(cellText(column.title, widths[i], column.align), palette.dim);
    run.bold = true;
  }
  return line;
};

const rowLine = (columns: TableColumn[], row: TableRow, widths: number[], selected: boolean): Line => {
  const line = new Line();
  if (selected) line.bg = palette.selectedBg;
  for (let i = 0; i < columns.length; i++) {
    if (i > 0) line.add(" ".repeat(gap), "");
    const column = columns[i];
    const cell = i < row.cells.length ? row.cells[i] : "";
    const fg = column.fg.length > 0 ? column.fg : row.fg.length > 0 ? row.fg : palette.paneText;
    const run = line.add(cellText(cell, widths[i], column.align), fg);
    run.dim = row.dim;
    run.bold = row.bold;
  }
  line.tag = row.id;
  return line;
};

/**
 * Lay out `columns` in `width` cells: fixed columns take their cells, flexible columns share what is
 * left by their weight and keep at least their minimum. Answers each column's width.
 */
export const layoutTable = (columns: TableColumn[], _rows: TableRow[], width: number): TableLayout => {
  const out = new TableLayout();
  const count = columns.length;
  if (count === 0) return out;
  const widths: number[] = [];
  for (let i = 0; i < count; i++) widths.push(0);
  const flex: number[] = [];
  let fixed = 0;
  for (let i = 0; i < count; i++) {
    const column = columns[i];
    if (column.width >= 1) {
      const w = Math.floor(column.width);
      widths[i] = w;
      fixed += w;
    } else {
      flex.push(i);
    }
  }
  let remaining = width - gap * Math.max(0, count - 1) - fixed;
  if (remaining < 0) remaining = 0;
  let active = flex.slice();
  let rem = remaining;
  while (active.length > 0) {
    let total = 0;
    for (let k = 0; k < active.length; k++) total += weightOf(columns[active[k]]);
    if (total <= 0) total = active.length;
    let constrained = -1;
    for (let k = 0; k < active.length; k++) {
      const i = active[k];
      const ideal = (rem * weightOf(columns[i])) / total;
      const min = columns[i].min > 0 ? Math.floor(columns[i].min) : 0;
      if (ideal < min) {
        constrained = i;
        break;
      }
    }
    if (constrained >= 0) {
      const min = columns[constrained].min > 0 ? Math.floor(columns[constrained].min) : 0;
      widths[constrained] = min;
      rem -= min;
      if (rem < 0) rem = 0;
      const next: number[] = [];
      for (let k = 0; k < active.length; k++) if (active[k] !== constrained) next.push(active[k]);
      active = next;
      continue;
    }
    let used = 0;
    for (let k = 0; k < active.length; k++) {
      const i = active[k];
      const ideal = (rem * weightOf(columns[i])) / total;
      const w = Math.floor(ideal);
      widths[i] = w;
      used += w;
    }
    let left = rem - used;
    for (let k = 0; k < active.length && left > 0; k++) {
      widths[active[k]] += 1;
      left--;
    }
    break;
  }
  out.widths = widths;
  return out;
};

/** All the styled lines of a table: the header row, then a line per row, the selected one filled. */
export const tableRows = (columns: TableColumn[], rows: TableRow[], width: number, selectedId = ""): Line[] => {
  const widths = layoutTable(columns, rows, width).widths;
  const lines: Line[] = [];
  lines.push(headerLine(columns, widths));
  for (let i = 0; i < rows.length; i++) lines.push(rowLine(columns, rows[i], widths, rows[i].id === selectedId));
  return lines;
};

class TableLines extends LineSource {
  private table: Table;

  constructor(table: Table) {
    super();
    this.table = table;
  }

  count(): number {
    return 1 + this.table.sortedRows().length;
  }

  line(index: number, width: number): Line {
    if (index === 0) return this.table.headerLine(width);
    const rows = this.table.sortedRows();
    const at = index - 1;
    if (at < 0 || at >= rows.length) return new Line();
    return this.table.lineFor(rows[at], width);
  }
}

export class Table extends View {
  columns: Prop<TableColumn[]>;
  rows: Prop<TableRow[]>;
  selected: Prop<string>;
  sortColumn: Prop<string>;
  sortDescending: Prop<boolean>;
  onActivate: ((id: string) => void) | null;
  onSelect: ((id: string) => void) | null;

  private list: LineView;
  private lines: TableLines;
  private pressedId: string;
  private lastRows: TableRow[] | null;
  private lastColumns: TableColumn[] | null;
  private lastSelected: string;
  private lastSortColumn: string;
  private lastSortDescending: boolean;

  constructor() {
    super();
    this.columns = this.prop<TableColumn[]>("columns", [] as TableColumn[]);
    this.rows = this.prop<TableRow[]>("rows", [] as TableRow[]);
    this.selected = this.prop<string>("selected", "");
    this.sortColumn = this.prop<string>("sortcolumn", "");
    this.sortDescending = this.prop<boolean>("sortdescending", false);
    this.onActivate = null;
    this.onSelect = null;
    this.pressedId = "";
    this.lastRows = null;
    this.lastColumns = null;
    this.lastSelected = "";
    this.lastSortColumn = "";
    this.lastSortDescending = false;
    this.box.flex = 1;
    this.list = new LineView();
    this.lines = new TableLines(this);
    this.list.setSource(this.lines);
  }

  /** The rows in display order, sorted by the sort column when one is named. */
  sortedRows(): TableRow[] {
    const rows = this.rows.value.slice();
    const column = this.sortColumn.value;
    if (column.length === 0) return rows;
    const columns = this.columns.value;
    let at = -1;
    for (let i = 0; i < columns.length; i++) if (columns[i].title === column) at = i;
    if (at < 0) return rows;
    const descending = this.sortDescending.value;
    rows.sort((a: TableRow, b: TableRow): number => {
      const av = at < a.cells.length ? a.cells[at] : "";
      const bv = at < b.cells.length ? b.cells[at] : "";
      const order = av < bv ? -1 : av > bv ? 1 : 0;
      return descending ? -order : order;
    });
    return rows;
  }

  /** Sort by the column titled `column`, ascending or descending, and keep the selection if it remains. */
  sortBy(column: string, descending = false): void {
    this.sortColumn.value = column;
    this.sortDescending.value = descending;
    const rows = this.sortedRows();
    let found = false;
    for (let i = 0; i < rows.length; i++) if (rows[i].id === this.selected.value) found = true;
    if (!found) this.selected.value = rows.length > 0 ? rows[0].id : "";
    this.pressedId = "";
    this.list.reveal(this.currentIndex(rows) + 1, false);
    if (this.currentIndex(rows) < 0) this.list.scrollTo(0);
    this.list.refresh();
  }

  /** The header row of the table at `width`. */
  headerLine(width: number): Line {
    const columns = this.columns.value;
    return headerLine(columns, layoutTable(columns, this.rows.value, width).widths);
  }

  /** The line of `row` at `width`, filled when it is the selected row. */
  lineFor(row: TableRow, width: number): Line {
    const columns = this.columns.value;
    return rowLine(columns, row, layoutTable(columns, this.rows.value, width).widths, row.id === this.selected.value);
  }

  private currentIndex(rows: TableRow[]): number {
    if (rows.length === 0) return -1;
    for (let i = 0; i < rows.length; i++) if (rows[i].id === this.selected.value) return i;
    return 0;
  }

  private selectId(id: string): void {
    if (this.selected.value === id) return;
    this.selected.value = id;
    this.$emit("select", id);
    if (this.onSelect !== null) this.onSelect(id);
  }

  private moveTo(index: number, rows: TableRow[]): void {
    if (index < 0 || index >= rows.length) return;
    this.pressedId = "";
    this.selectId(rows[index].id);
    this.list.reveal(index + 1, false);
  }

  private activate(row: TableRow): void {
    this.$emit("activate", row.id);
    if (this.onActivate !== null) this.onActivate(row.id);
  }

  private cycleSort(): boolean {
    const columns = this.columns.value;
    if (columns.length === 0) return false;
    let at = -1;
    for (let i = 0; i < columns.length; i++) if (columns[i].title === this.sortColumn.value) at = i;
    if (at < 0) {
      this.sortBy(columns[0].title, false);
      return true;
    }
    if (!this.sortDescending.value) {
      this.sortBy(columns[at].title, true);
      return true;
    }
    const next = (at + 1) % columns.length;
    this.sortBy(columns[next].title, false);
    return true;
  }

  /** Handle a key, answering whether it was used. */
  key(e: KeyEvent): boolean {
    const rows = this.sortedRows();
    const at = this.currentIndex(rows);
    const page = Math.max(1, this.list.rows);
    if (e.typedText() === "s" && this.columns.value.length > 0) return this.cycleSort();
    switch (e.key) {
      case "up":
        if (rows.length === 0) return false;
        this.moveTo(at - 1 < 0 ? 0 : at - 1, rows);
        return true;
      case "down":
        if (rows.length === 0) return false;
        this.moveTo(at + 1 >= rows.length ? rows.length - 1 : at + 1, rows);
        return true;
      case "pageup":
        if (rows.length === 0) return false;
        this.moveTo(at - page < 0 ? 0 : at - page, rows);
        return true;
      case "pagedown":
        if (rows.length === 0) return false;
        this.moveTo(at + page >= rows.length ? rows.length - 1 : at + page, rows);
        return true;
      case "home":
        if (rows.length === 0) return false;
        this.moveTo(0, rows);
        return true;
      case "end":
        if (rows.length === 0) return false;
        this.moveTo(rows.length - 1, rows);
        return true;
      case "enter": {
        if (at < 0) return false;
        this.selectId(rows[at].id);
        this.activate(rows[at]);
        return true;
      }
      default:
        return false;
    }
  }

  private pressRow(row: TableRow): void {
    const rows = this.sortedRows();
    if (this.pressedId === row.id) {
      this.pressedId = "";
      this.activate(row);
      return;
    }
    this.pressedId = row.id;
    this.selectId(row.id);
    for (let i = 0; i < rows.length; i++) if (rows[i].id === row.id) this.list.reveal(i + 1, false);
  }

  private press(e: CustomEvent): void {
    const detail = e.detail;
    if (!(detail instanceof LinePress)) return;
    if (detail.index <= 0) return;
    const rows = this.sortedRows();
    const at = detail.index - 1;
    if (at < 0 || at >= rows.length) return;
    e.consume();
    this.pressRow(rows[at]);
  }

  private sync(): void {
    const rows = this.rows.value;
    const columns = this.columns.value;
    const selected = this.selected.value;
    const sortColumn = this.sortColumn.value;
    const sortDescending = this.sortDescending.value;
    const changed =
      rows !== this.lastRows ||
      columns !== this.lastColumns ||
      selected !== this.lastSelected ||
      sortColumn !== this.lastSortColumn ||
      sortDescending !== this.lastSortDescending;
    this.lastRows = rows;
    this.lastColumns = columns;
    this.lastSelected = selected;
    this.lastSortColumn = sortColumn;
    this.lastSortDescending = sortDescending;
    if (changed) this.list.refresh();
  }

  override render(): unknown {
    this.sync();
    return html`<box flex=1 @press=${(e: CustomEvent) => this.press(e)}>${this.list}</box>`;
  }
}

define("tui-table", Table);
