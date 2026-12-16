/**
 * @file The table: its column layout, its clipped and aligned cells, the selected row's fill, the
 * keys moving the selection, Enter and presses, sorting, the window over a long list, and events.
 */
import { CustomEvent, KeyEvent, MouseEvent, View, hitTest, html } from "@lightstart/light/native/tui";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { palette } from "../palette.ts";
import { Table, TableColumn, TableRow, layoutTable, tableRows } from "../table.ts";

const key = (name: string, text = ""): KeyEvent => new KeyEvent(name, text, false, false, false);

const columns = (): TableColumn[] => [
  new TableColumn("Id", 4),
  new TableColumn("Name", 0),
  new TableColumn("Stage", 0, 0, "right"),
];

const rows = (): TableRow[] => [
  new TableRow("r1", ["1", "Write a report", "Review"]),
  new TableRow("r2", ["2", "Call", "Done"]),
  new TableRow("r3", ["3", "A very long title", "Applied"]),
];

const widths = layoutTable(columns(), rows(), 30).widths;
eq("fixed columns keep their cells and flexible ones share the rest", widths.join(","), "4,11,11");

const mins = layoutTable(
  [new TableColumn("A", 4), new TableColumn("B", 0, 8), new TableColumn("C", 0)],
  [] as TableRow[],
  20,
).widths;
eq("a flexible column keeps its minimum", mins.join(","), "4,8,4");

const shares = layoutTable([new TableColumn("A", 0), new TableColumn("B", 0.5)], [] as TableRow[], 32).widths;
eq("a share under one weights the space left", shares.join(","), "20,10");

const lines = tableRows(columns(), rows(), 20, "r1");
eq("the header comes first", String(lines.length), "4");
eq("the header is dim and bold", lines[0].runs[0].text + ":" + lines[0].runs[0].fg + ":" + String(lines[0].runs[0].bold), "Id  :gray:true");
eq("a cell clips with an ellipsis", lines[1].runs[2].text, "Write…");
eq("a longer cell clips too", lines[3].runs[2].text, "A ver…");
eq("a right-aligned cell pads on the left", lines[1].runs[4].text, "Review");
eq("the selected row is filled", lines[1].bg + ":" + lines[2].bg, palette.selectedBg + ":");

const styled = tableRows(
  [new TableColumn("Name", 10, 0, "left", "blue"), new TableColumn("Other", 6)],
  [new TableRow("x", ["Jane", "Dev"], "red", true, true)],
  20,
  "",
);
const styledRun = styled[1].runs[0];
eq("a column's fg colors its cells", styledRun.fg, "blue");
eq("a row's fg, dim and bold reach its cells", styled[1].runs[2].fg + ":" + String(styled[1].runs[2].dim) + ":" + String(styled[1].runs[2].bold), "red:true:true");

const table = new Table();
table.columns.value = columns();
table.rows.value = rows();
table.selected.value = "r1";
const head = new Headless(table, 30, 6);
head.paint();
eq("the first row starts selected", table.selected.value, "r1");
table.key(key("down"));
eq("Down moves the selection", table.selected.value, "r2");
table.key(key("down"));
eq("and again", table.selected.value, "r3");
table.key(key("down"));
eq("Down stops at the last row", table.selected.value, "r3");
table.key(key("pageup"));
eq("PageUp moves a page up", table.selected.value, "r1");
table.key(key("pagedown"));
eq("PageDown moves a page down", table.selected.value, "r3");
table.key(key("home"));
eq("Home is the first row", table.selected.value, "r1");
table.key(key("end"));
eq("End is the last row", table.selected.value, "r3");
table.key(key("up"));
eq("Up moves back", table.selected.value, "r2");

const activated: string[] = [];
table.onActivate = (id: string) => activated.push(id);
table.onSelect = (id: string) => activated.push("select:" + id);
table.key(key("enter"));
eq("Enter activates the selected row", activated.join(","), "r2");

let sorted = table.sortedRows();
eq("unsorted rows keep their order", sorted.map((r: TableRow): string => r.id).join(","), "r1,r2,r3");
table.sortBy("Name", false);
sorted = table.sortedRows();
eq("sortBy sorts by a column ascending", sorted.map((r: TableRow): string => r.id).join(","), "r3,r2,r1");
table.sortBy("Name", true);
sorted = table.sortedRows();
eq("and descending", sorted.map((r: TableRow): string => r.id).join(","), "r1,r2,r3");
table.selected.value = "r2";
table.sortBy("Stage", false);
eq("the selection stays on its id when sorting", table.selected.value, "r2");
eq("the sort column is a prop", table.sortColumn.value + ":" + String(table.sortDescending.value), "Stage:false");
table.key(key("char", "s"));
eq("the s key cycles to descending on the same column", table.sortColumn.value + ":" + String(table.sortDescending.value), "Stage:true");
table.key(key("char", "s"));
eq("and then to the next column ascending", table.sortColumn.value + ":" + String(table.sortDescending.value), "Id:false");

const pressed = new Table();
pressed.columns.value = columns();
pressed.rows.value = rows();
pressed.selected.value = "r1";
const pressHead = new Headless(pressed, 30, 6);
pressHead.paint();
const pressLog: string[] = [];
pressed.onActivate = (id: string) => pressLog.push("activate:" + id);
pressed.onSelect = (id: string) => pressLog.push("select:" + id);
const press = (y: number): void => {
  const target = hitTest(pressHead.root, 2, y);
  if (target !== null) {
    target.dispatch(new MouseEvent("mousedown", 2, y, 0, false, false, false));
    target.dispatch(new MouseEvent("mouseup", 2, y, 0, false, false, false));
  }
  pressHead.paint();
};
press(2);
eq("a press selects a row", pressed.selected.value + ":" + pressLog.join(","), "r2:select:r2");
press(2);
eq("a second press activates it", pressLog.join(","), "select:r2,activate:r2");
press(1);
eq("a press on another row selects it", pressed.selected.value, "r1");

const events = new Table();
events.columns.value = columns();
events.rows.value = rows();
events.selected.value = "r1";
class Host extends View {
  got: string[] = [];
  inner: Table;
  constructor(inner: Table) {
    super();
    this.inner = inner;
  }
  override render(): unknown {
    return html`<box @activate=${(e: CustomEvent) => this.got.push("activate:" + String(e.detail))} @select=${(e: CustomEvent) => this.got.push("select:" + String(e.detail))}>${this.inner}</box>`;
  }
}
const host = new Host(events);
const hostHead = new Headless(host, 30, 6);
hostHead.paint();
events.key(key("down"));
events.key(key("enter"));
eq("the view emits select and activate to its parent", host.got.join(","), "select:r2,activate:r2");
hostHead.unmount();

const longRows: TableRow[] = [];
for (let i = 0; i < 200; i++) longRows.push(new TableRow("r" + String(i), [String(i), "Row " + String(i), "Stage"]));
const longTable = new Table();
longTable.columns.value = columns();
longTable.rows.value = longRows;
longTable.selected.value = "r0";
const longHead = new Headless(longTable, 30, 5);
longHead.paint();
const firstScreen = longHead.screen().join("\n");
ok("the window shows the header and the first rows", firstScreen.indexOf("Id") >= 0 && firstScreen.indexOf("Row 0") >= 0);
ok("and not a row far down", firstScreen.indexOf("Row 100") < 0);
longTable.key(key("end"));
longHead.paint();
const lastScreen = longHead.screen().join("\n");
ok("End reveals the last row", lastScreen.indexOf("Row 199") >= 0);
ok("and the first row left the window", lastScreen.indexOf("Row 0 ") < 0);

head.unmount();
pressHead.unmount();
longHead.unmount();
done();
