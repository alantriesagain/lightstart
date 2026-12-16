// The plugin API's `ui.table`, `ui.agenda` and `ui.lanes`: light's Table, Agenda and Lanes
// (@lightstart/tui) laid out natively at a width and answered as a plugin's rows, with the id each
// row stands for, so a panel draws them and maps a press back to its item.
import { recordOf } from "@lightstart/lib/json.ts";
import type { Line } from "@lightstart/light/native/tui/lines.ts";
import { AgendaItem, agendaRows } from "@lightstart/tui/agenda.ts";
import { Lane, LaneCard, lanesRows } from "@lightstart/tui/lanes.ts";
import { TableColumn, TableRow, tableRows } from "@lightstart/tui/table.ts";
import { json, listText, objectText } from "./values.ts";

const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const number = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const items = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);

/** A Line as a plugin's row, with the id its tag holds ("" for none), as `{ rows, ids }`' parts. */
const rowText = (line: Line): string => {
  const runs: string[] = [];
  for (const r of line.runs) {
    const keys: string[] = ["text"];
    const values: string[] = [json(r.text)];
    if (r.fg.length > 0) {
      keys.push("fg");
      values.push(json(r.fg));
    }
    if (r.bg.length > 0) {
      keys.push("bg");
      values.push(json(r.bg));
    }
    if (r.bold) {
      keys.push("bold");
      values.push("true");
    }
    if (r.dim) {
      keys.push("dim");
      values.push("true");
    }
    runs.push(objectText(keys, values));
  }
  return line.bg.length > 0 ? objectText(["bg", "runs"], [json(line.bg), listText(runs)]) : objectText(["runs"], [listText(runs)]);
};

/** `lines` as `{ rows, ids }`. */
const answerRows = (lines: Line[]): string => {
  const rows: string[] = [];
  const ids: string[] = [];
  for (const l of lines) {
    rows.push(rowText(l));
    ids.push(json(typeof l.tag === "string" ? l.tag : ""));
  }
  return objectText(["rows", "ids"], [listText(rows), listText(ids)]);
};

/** `ui.table(columns, rows, width, selected)`: the header row, then a row per item. */
export const tableText = (columnsV: unknown, rowsV: unknown, width: number, selected: string): string => {
  const columns: TableColumn[] = [];
  for (const v of items(columnsV)) {
    const c = recordOf(v);
    if (c === null) continue;
    columns.push(new TableColumn(text(c["title"]), number(c["width"], 0), number(c["min"], 0), text(c["align"]) === "right" ? "right" : "left", text(c["fg"])));
  }
  const rows: TableRow[] = [];
  for (const v of items(rowsV)) {
    const r = recordOf(v);
    if (r === null) continue;
    const cells: string[] = [];
    for (const cell of items(r["cells"])) cells.push(text(cell));
    rows.push(new TableRow(text(r["id"]), cells, text(r["fg"]), r["dim"] === true, r["bold"] === true));
  }
  return answerRows(tableRows(columns, rows, Math.max(1, width), selected));
};

/** `ui.agenda(items, width, now, selected)`: the items under day headings (a heading's id is ""). */
export const agendaText = (itemsV: unknown, width: number, now: number, selected: string): string => {
  const list: AgendaItem[] = [];
  for (const v of items(itemsV)) {
    const i = recordOf(v);
    if (i === null) continue;
    list.push(new AgendaItem(text(i["id"]), text(i["title"]), number(i["due"], 0), i["hasTime"] === true, text(i["detail"]), i["done"] === true));
  }
  return answerRows(agendaRows(list, Math.max(1, width), now, selected));
};

/** `ui.lanes(lanes, width, selected)`: the board's rows (a row stands for no single card: its ids are ""). */
export const lanesText = (lanesV: unknown, width: number, selected: string): string => {
  const lanes: Lane[] = [];
  for (const v of items(lanesV)) {
    const l = recordOf(v);
    if (l === null) continue;
    const cards: LaneCard[] = [];
    for (const cv of items(l["cards"])) {
      const c = recordOf(cv);
      if (c !== null) cards.push(new LaneCard(text(c["id"]), text(c["title"]), text(c["detail"]), text(c["fg"])));
    }
    lanes.push(new Lane(text(l["title"]), cards));
  }
  return answerRows(lanesRows(lanes, Math.max(1, width), selected));
};
