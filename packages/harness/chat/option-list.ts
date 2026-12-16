// The answer rows of a request, shared by the chat's panel and the orchestrator's inbox: the options
// a question, a plan or a permission offers, one list with the cursor, the marks of a multi-select,
// the chosen row of a single one, and the keys the Select control handles. The panel draws the list
// with the Select itself; the inbox keeps its rows inside a LineView's lines and draws each one with
// drawOptionRow, the line form of the same row.
import { type KeyEvent } from "@lightstart/light/native/tui";
import { Line } from "@lightstart/light/native/tui/lines.ts";
import { Select, SelectItem } from "@lightstart/tui/select.ts";
import { glyphs } from "@lightstart/tui/glyphs.ts";
import { palette } from "@lightstart/tui/palette.ts";

/** The rows of a plan's approval. */
export const planItems = (): SelectItem[] => {
  const out: SelectItem[] = [];
  out.push(new SelectItem("0", "Yes, start", "leaves plan mode"));
  out.push(new SelectItem("1", "No, keep planning", "write what to change below, Enter sends it"));
  return out;
};

/** A permission's choices, in the order the agent offered them. */
export const choiceItems = (choices: string[]): SelectItem[] => {
  const out: SelectItem[] = [];
  for (let i = 0; i < choices.length; i++) out.push(new SelectItem(String(i), choices[i], ""));
  return out;
};

/** A question's options, followed by "Something else" when the user may answer in their own words. */
export const questionItems = (labels: string[], details: string[], something: string): SelectItem[] => {
  const out: SelectItem[] = [];
  for (let i = 0; i < labels.length; i++) out.push(new SelectItem(String(i), labels[i], i < details.length ? details[i] : ""));
  if (something.length > 0) out.push(new SelectItem(String(labels.length), "Something else", something));
  return out;
};

/** Draw one option as a line, the line form of the Select's row: cursor, number, mark, label, detail. */
export const drawOptionRow = (line: Line, label: string, detail: string, number: number, on: boolean, multi: boolean, marked: boolean, valued: boolean): void => {
  if (on) line.bg = palette.selectedBg;
  line.add(on ? glyphs.cursor + " " : "  ", on ? palette.warn : palette.dim);
  line.add(String(number + 1) + ". ", on ? palette.warn : palette.dim);
  if (multi) line.add((marked ? glyphs.checked : glyphs.unchecked) + " ", on ? palette.paneText : palette.link);
  else if (valued) line.add(glyphs.chosen + " ", palette.link);
  line.add((on ? "\u25b8 " : "") + label, on ? palette.paneText : palette.dim);
  if (detail.length > 0) line.add("  " + detail, palette.dim);
};

/** A request's option rows as a Select, its cursor and marks kept here so both views answer alike. */
export class OptionList {
  readonly select = new Select();
  items: SelectItem[] = [];
  multi = false;
  cursor = 0;
  marks: Set<number> = new Set<number>();
  value = "";
  /** Called with the row a single choice landed on, or a row toggled in a multi-select. */
  onChoose: ((row: number) => void) | null = null;

  private picked = false;

  constructor() {
    this.select.typeahead.value = false;
    this.select.numbered.value = true;
    this.select.onChoose = (value: string) => this.chose(value);
  }

  setItems(items: SelectItem[], multi: boolean): void {
    this.items = items;
    this.multi = multi;
    this.select.rows.value = Math.max(1, items.length);
  }

  /** Write the state into the Select before it draws or takes a key. */
  sync(): void {
    this.select.items.value = this.items;
    this.select.multi.value = this.multi;
    this.select.cursor.value = this.cursor;
    this.select.chosen.value = this.chosenValues();
    this.select.value.value = this.value;
  }

  /** Route a key through the Select, keeping its cursor and marks. Answers whether it took it. */
  key(e: KeyEvent): boolean {
    this.sync();
    this.picked = false;
    const used = this.select.key(e);
    if (this.picked) return used;
    if (this.select.cursor.value >= 0) this.cursor = this.select.cursor.value;
    if (this.multi) this.readMarks();
    return used;
  }

  /** Draw row `index` into a line, the cursor row when `on`. */
  lineInto(line: Line, index: number, on: boolean): void {
    const item = this.items[index];
    if (item === undefined) return;
    drawOptionRow(line, item.label, item.detail, index, on, this.multi, this.marks.has(index), this.value === item.value);
  }

  private chose(value: string): void {
    this.picked = true;
    if (this.select.cursor.value >= 0) this.cursor = this.select.cursor.value;
    if (this.multi) this.readMarks();
    if (this.onChoose !== null) this.onChoose(Number(value));
  }

  private readMarks(): void {
    this.marks.clear();
    for (const value of this.select.chosen.value) this.marks.add(Number(value));
  }

  private chosenValues(): string[] {
    const out: string[] = [];
    for (const index of Array.from(this.marks)) out.push(String(index));
    return out;
  }
}
