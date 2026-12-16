// A plugin's choice, drawn as a Select in a dropdown layer: the rows under the cell it opened from,
// the list windowed and, when the pick filters, narrowed by what is typed. Extra keys close it and
// answer that key ("t" for a session's terminal), Escape and a press outside dismiss it.
import { palette } from "@lightstart/tui/palette.ts";
import { Select, SelectItem } from "@lightstart/tui/select.ts";
import { type KeyEvent, type MouseEvent, TBox, find, html, stringWidth, View } from "@lightstart/light/native/tui";

/** What a pick answers: the item under the cursor's value, and the key that closed it ("" when dismissed). */
export class Chosen {
  readonly value: string;
  readonly key: string;

  constructor(value: string, key: string) {
    this.value = value;
    this.key = key;
  }
}

/** The rows of the widest item, as the Select draws them. */
const contentWidth = (items: SelectItem[]): number => {
  let width = 0;
  for (const item of items) {
    let w = stringWidth("›") + 1 + stringWidth(item.label);
    if (item.detail.length > 0) w += 2 + stringWidth(item.detail);
    if (w > width) width = w;
  }
  return width;
};

export class Chooser extends View {
  readonly select = new Select();
  private readonly keys: string[];
  private readonly x: number;
  private readonly y: number;
  private readonly onDone: (chosen: Chosen) => void;
  private done: boolean;

  constructor(items: SelectItem[], filtering: boolean, keys: string[], x: number, y: number, onDone: (chosen: Chosen) => void) {
    super();
    this.keys = keys;
    this.x = x;
    this.y = y;
    this.onDone = onDone;
    this.done = false;
    this.select.items.value = items;
    this.select.mode.value = "list";
    this.select.filtering.value = filtering;
    this.select.rows.value = Math.max(1, Math.min(12, items.length));
    this.select.onChoose = (value: string): void => this.finish(value, "enter");
  }

  /** The rows as the list draws them: a label and its detail, one line each. */
  labels(): string[] {
    const out: string[] = [];
    for (const item of this.select.items.value) out.push(item.detail.length > 0 ? item.label + " " + item.detail : item.label);
    return out;
  }

  /** Choose the first row whose label contains `text`, as Enter on it would. */
  pick(text: string): boolean {
    const items = this.select.items.value;
    for (let i = 0; i < items.length; i++) {
      if (!items[i].label.includes(text)) continue;
      this.select.cursor.value = i;
      this.finish(items[i].value, "enter");
      return true;
    }
    return false;
  }

  /** Dismiss it, answering nothing. */
  cancel(): void {
    this.finish("", "");
  }

  private finish(value: string, key: string): void {
    if (this.done) return;
    this.done = true;
    this.onDone(new Chosen(value, key));
  }

  /** The key that closes this pick, or "" for one that does not. */
  private extra(e: KeyEvent): string {
    for (const key of this.keys) if (e.key === key || (e.key === "char" && e.text === key)) return key;
    return "";
  }

  private currentValue(): string {
    const items = this.select.items.value;
    const at = this.select.cursor.value;
    if (at >= 0 && at < items.length) return items[at].value;
    return items.length > 0 ? items[0].value : "";
  }

  key(e: KeyEvent): boolean {
    if (this.done) return false;
    if (e.key === "escape") {
      this.finish("", "");
      return true;
    }
    const extra = this.extra(e);
    if (extra.length > 0) {
      this.finish(this.currentValue(), extra);
      return true;
    }
    return this.select.key(e);
  }

  private layerDown(e: MouseEvent): void {
    const layer = find(this.box, (el) => el instanceof TBox && el.layer);
    if (!(layer instanceof TBox)) return;
    const inside = e.x >= layer.x && e.x < layer.x + layer.w && e.y >= layer.y && e.y < layer.y + layer.h;
    if (inside) return;
    e.consume();
    this.finish("", "");
  }

  override render(): unknown {
    if (this.done) return null;
    const width = contentWidth(this.select.items.value) + 4;
    return html`<box layer backdrop layerX=${this.x} layerY=${this.y + 1} width=${width} padding=1 border borderStyle="cell" borderColor=${palette.border} bg=${palette.codeBg} shadow="#000000" @mousedown=${(e: MouseEvent) => this.layerDown(e)}>${this.select}</box>`;
  }
}
