/**
 * @file A select: a list to pick one item from, or several, either inline or as a dropdown. The rows
 * show a cursor, an optional number, a mark, the label and its detail; a header heads a group and is
 * never chosen. The keys move over the enabled rows, choose with Enter (or submit in multi), toggle
 * with Space, choose a number when numbered, filter or type ahead with letters (type-ahead can be
 * turned off so letters belong elsewhere), and close a dropdown with Escape. Mouse presses choose a
 * row and the wheel scrolls the window.
 */
import { TBox, View, define, find, html, signal, stringWidth } from "@lightstart/light/native/tui";
import type { KeyEvent, MouseEvent, Prop, Signal, TemplateResult, WheelEvent } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { Typeahead, firstEnabled, stepIndex } from "./navigation.ts";
import { palette } from "./palette.ts";

/** One row of a select: a value, its label, its detail, and whether it can be chosen. A header heads a group. */
export class SelectItem {
  value: string;
  label: string;
  detail: string;
  enabled: boolean;
  header: boolean;

  constructor(value: string, label: string, detail = "") {
    this.value = value;
    this.label = label;
    this.detail = detail;
    this.enabled = true;
    this.header = false;
  }

  /** A group heading: drawn dim bold, never the cursor, never chosen. */
  static heading(label: string): SelectItem {
    const item = new SelectItem("", label, "");
    item.header = true;
    item.enabled = false;
    return item;
  }
}

export class Select extends View {
  items: Prop<SelectItem[]>;
  cursor: Prop<number>;
  value: Prop<string>;
  chosen: Prop<string[]>;
  multi: Prop<boolean>;
  numbered: Prop<boolean>;
  filtering: Prop<boolean>;
  rows: Prop<number>;
  mode: Prop<string>;
  placeholder: Prop<string>;
  open: Prop<boolean>;
  typeahead: Prop<boolean>;

  /** Read by type-ahead when filtering is off; a test sets it so the clock is explicit. */
  clock: (() => number) | null;
  onChoose: ((value: string) => void) | null;
  onHighlight: ((value: string) => void) | null;
  onSubmit: ((value: string, values: string[]) => void) | null;
  onOpen: ((open: boolean) => void) | null;

  private filter: Signal<string>;
  private top: number;
  private lookup: Typeahead;

  constructor() {
    super();
    this.items = this.prop<SelectItem[]>("items", [] as SelectItem[]);
    this.cursor = this.prop<number>("cursor", -1);
    this.value = this.prop<string>("value", "");
    this.chosen = this.prop<string[]>("chosen", [] as string[]);
    this.multi = this.prop<boolean>("multi", false);
    this.numbered = this.prop<boolean>("numbered", false);
    this.filtering = this.prop<boolean>("filtering", false);
    this.rows = this.prop<number>("rows", 8);
    this.mode = this.prop<string>("mode", "list");
    this.placeholder = this.prop<string>("placeholder", "");
    this.open = this.prop<boolean>("open", false);
    this.typeahead = this.prop<boolean>("typeahead", true);
    this.clock = null;
    this.onChoose = null;
    this.onHighlight = null;
    this.onSubmit = null;
    this.onOpen = null;
    this.filter = signal("");
    this.top = 0;
    this.lookup = new Typeahead();
  }

  /** The rows after the filter, headers kept only over a group that matched. */
  private visibleItems(): SelectItem[] {
    const all = this.items.value;
    if (!this.filtering.value) return all;
    const text = this.filter.value.trim().toLowerCase();
    if (text.length === 0) return all;
    const words = text.split(/\s+/);
    const out: SelectItem[] = [];
    let header: SelectItem | null = null;
    let matches: SelectItem[] = [];
    for (const item of all) {
      if (item.header) {
        this.appendGroup(out, header, matches, words);
        header = item;
        matches = [];
        continue;
      }
      if (this.matchesWords(item, words)) matches.push(item);
    }
    this.appendGroup(out, header, matches, words);
    return out;
  }

  /** Push a group's matches, a prefix match of the first word ranked first, behind its header. */
  private appendGroup(out: SelectItem[], header: SelectItem | null, matches: SelectItem[], words: string[]): void {
    if (matches.length === 0) return;
    if (header !== null) out.push(header);
    const first = words.length > 0 ? words[0] : "";
    const ranked = matches.slice();
    ranked.sort((a, b) => this.rank(a, first) - this.rank(b, first));
    for (const item of ranked) out.push(item);
  }

  private rank(item: SelectItem, first: string): number {
    return item.label.toLowerCase().startsWith(first) ? 0 : 1;
  }

  private matchesWords(item: SelectItem, words: string[]): boolean {
    const text = (item.label + " " + item.detail).toLowerCase();
    for (const word of words) if (text.indexOf(word) < 0) return false;
    return true;
  }

  private enabledOf(items: SelectItem[]): boolean[] {
    const out: boolean[] = [];
    for (const item of items) out.push(item.enabled && !item.header);
    return out;
  }

  /** Other rows while it is shown (a list that arrived): the filter stays, and the cursor on the value it was on once it moved. */
  replace(items: SelectItem[]): void {
    const before = this.visibleItems();
    const at = this.cursor.value;
    const held = at > 0 && at < before.length ? before[at].value : "";
    this.items.value = items;
    if (held.length === 0) return;
    const after = this.visibleItems();
    for (let i = 0; i < after.length; i++) {
      if (after[i].header || after[i].value !== held) continue;
      this.cursor.value = i;
      this.ensureVisible(i, after.length);
      return;
    }
  }

  private rowLimit(): number {
    const n = Math.floor(this.rows.value);
    return n > 0 ? n : 1;
  }

  private currentIndex(items: SelectItem[]): number {
    const at = this.cursor.value;
    if (at >= 0 && at < items.length && items[at].enabled && !items[at].header) return at;
    return firstEnabled(0, 1, items.length, this.enabledOf(items));
  }

  private ensureVisible(index: number, count: number): void {
    const limit = this.rowLimit();
    if (index < this.top) this.top = index;
    if (index >= this.top + limit) this.top = index - limit + 1;
    const max = Math.max(0, count - limit);
    if (this.top > max) this.top = max;
    if (this.top < 0) this.top = 0;
  }

  private moveTo(index: number, items: SelectItem[]): void {
    if (index < 0 || index >= items.length) return;
    const item = items[index];
    this.cursor.value = index;
    this.ensureVisible(index, items.length);
    this.$emit("highlight", item.value);
    if (this.onHighlight !== null) this.onHighlight(item.value);
  }

  private isChosen(item: SelectItem): boolean {
    if (this.multi.value) return this.chosen.value.indexOf(item.value) >= 0;
    return this.value.value === item.value;
  }

  private chooseAt(index: number, items: SelectItem[]): void {
    const item = items[index];
    if (item === undefined || item.header || !item.enabled) return;
    if (this.multi.value) this.toggleAt(index, items);
    else this.chooseSingle(index, items);
  }

  private chooseSingle(index: number, items: SelectItem[]): void {
    const item = items[index];
    this.cursor.value = index;
    this.value.value = item.value;
    this.$emit("change", item.value);
    if (this.onChoose !== null) this.onChoose(item.value);
    this.$emit("highlight", item.value);
    if (this.onHighlight !== null) this.onHighlight(item.value);
  }

  private toggleAt(index: number, items: SelectItem[]): void {
    const item = items[index];
    const chosen = this.chosen.value.slice();
    const at = chosen.indexOf(item.value);
    if (at >= 0) chosen.splice(at, 1);
    else chosen.push(item.value);
    this.chosen.value = chosen;
    this.$emit("change", chosen);
    if (this.onChoose !== null) this.onChoose(item.value);
    this.$emit("highlight", item.value);
    if (this.onHighlight !== null) this.onHighlight(item.value);
  }

  private submit(items: SelectItem[]): void {
    if (this.multi.value) {
      const values = this.chosen.value.slice();
      this.$emit("submit", values);
      if (this.onSubmit !== null) this.onSubmit("", values);
      return;
    }
    const at = this.currentIndex(items);
    const value = at >= 0 ? items[at].value : this.value.value;
    this.$emit("submit", value);
    if (this.onSubmit !== null) this.onSubmit(value, this.chosen.value.slice());
  }

  private setOpen(open: boolean): void {
    if (this.open.value === open) return;
    this.open.value = open;
    this.$emit("open", open);
    if (this.onOpen !== null) this.onOpen(open);
  }

  /** Handle a key, answering whether it was used. */
  key(e: KeyEvent): boolean {
    const dropdown = this.mode.value === "dropdown";
    if (dropdown && !this.open.value) {
      if (e.key === "enter" || e.key === "down" || e.key === "up" || e.typedText() === " ") {
        this.setOpen(true);
        return true;
      }
      return false;
    }
    const items = this.visibleItems();
    const enabled = this.enabledOf(items);
    const at = this.currentIndex(items);
    if (e.ctrl && e.key === "p") {
      this.moveTo(stepIndex(at, -1, items.length, true, enabled), items);
      return true;
    }
    if (e.ctrl && e.key === "n") {
      this.moveTo(stepIndex(at, 1, items.length, true, enabled), items);
      return true;
    }
    switch (e.key) {
      case "up":
        this.moveTo(stepIndex(at, -1, items.length, true, enabled), items);
        return true;
      case "down":
        this.moveTo(stepIndex(at, 1, items.length, true, enabled), items);
        return true;
      case "pageup":
        this.moveTo(stepIndex(at, -this.rowLimit(), items.length, false, enabled), items);
        return true;
      case "pagedown":
        this.moveTo(stepIndex(at, this.rowLimit(), items.length, false, enabled), items);
        return true;
      case "home":
        this.moveTo(firstEnabled(0, 1, items.length, enabled), items);
        return true;
      case "end":
        this.moveTo(firstEnabled(items.length - 1, -1, items.length, enabled), items);
        return true;
      case "enter": {
        this.submit(items);
        if (at >= 0 && !this.multi.value) this.chooseSingle(at, items);
        if (dropdown) this.setOpen(false);
        return true;
      }
      case "escape":
        if (dropdown) {
          this.setOpen(false);
          return true;
        }
        return false;
      case "backspace":
        if (this.filtering.value) {
          const text = this.filter.value;
          if (text.length === 0) return false;
          this.filter.value = text.slice(0, -1);
          this.resetFilter(items);
          return true;
        }
        return false;
      default:
        break;
    }
    const text = e.typedText();
    if (text.length > 0) {
      if (text === " " && !this.filtering.value) {
        if (this.multi.value && at >= 0) {
          this.toggleAt(at, items);
          return true;
        }
        return false;
      }
      if (this.filtering.value) {
        this.filter.value = this.filter.value + text;
        this.resetFilter(items);
        return true;
      }
      if (this.numbered.value) {
        const digit = Number(text);
        if (text.length === 1 && digit >= 1 && digit <= 9) {
          const target = this.numberedIndex(items, digit);
          if (target >= 0) {
            this.chooseAt(target, items);
            this.moveTo(target, items);
            return true;
          }
        }
      }
      const labels: string[] = [];
      for (const item of items) labels.push(item.label);
      if (!this.typeahead.value) return false;
      const now = this.clock !== null ? this.clock() : Date.now();
      const found = this.lookup.type(text, now, at, labels, enabled);
      if (found >= 0) {
        this.moveTo(found, items);
        return true;
      }
      return false;
    }
    return false;
  }

  private resetFilter(items: SelectItem[]): void {
    const next = this.visibleItems();
    this.top = 0;
    const first = firstEnabled(0, 1, next.length, this.enabledOf(next));
    if (first >= 0) this.moveTo(first, next);
    else this.cursor.value = -1;
    if (items.length === 0) return;
  }

  private numberedIndex(items: SelectItem[], digit: number): number {
    let seen = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.header || !item.enabled) continue;
      seen++;
      if (seen === digit) return i;
    }
    return -1;
  }

  private filterLine(): TemplateResult | null {
    if (!this.filtering.value) return null;
    const text = this.filter.value;
    if (text.length === 0) return null;
    return html`<box><text fg=${palette.dim}>${text}</text></box>`;
  }

  private hint(text: string): TemplateResult {
    return html`<box><text fg=${palette.dim}>${text}</text></box>`;
  }

  private markWidth(): number {
    return stringWidth(this.multi.value ? glyphs.unchecked : glyphs.chosen);
  }

  private numbersOf(items: SelectItem[]): number[] {
    const out: number[] = [];
    let seen = 0;
    for (const item of items) {
      if (item.header || !item.enabled) out.push(0);
      else {
        seen++;
        out.push(seen);
      }
    }
    return out;
  }

  private rowOf(item: SelectItem, index: number, cursor: number, number: number): TemplateResult {
    const on = index === cursor && !item.header;
    const bg = on ? palette.selectedBg : "";
    const fg = item.header ? palette.dim : item.enabled ? palette.paneText : palette.dim;
    const bold = on || item.header;
    const cursorText = on ? glyphs.cursor : " ".repeat(stringWidth(glyphs.cursor));
    const parts: TemplateResult[] = [];
    parts.push(html`<text fg=${palette.dim}>${cursorText + " "}</text>`);
    if (this.numbered.value) {
      const label = number > 0 && number <= 9 ? String(number) + ". " : "   ";
      parts.push(html`<text fg=${palette.dim}>${label}</text>`);
    }
    // One choice with nothing chosen yet has no mark column, so its labels sit right after the numbers.
    const marks = this.multi.value || this.value.value.length > 0;
    if (!marks) {
      // no mark column
    } else if (item.header) parts.push(html`<text fg=${palette.dim}>${" ".repeat(this.markWidth())}</text>`);
    else if (this.multi.value) parts.push(html`<text fg=${on ? palette.paneText : palette.link}>${this.isChosen(item) ? glyphs.checked : glyphs.unchecked}</text>`);
    else parts.push(html`<text fg=${palette.link}>${this.isChosen(item) ? glyphs.chosen : " ".repeat(this.markWidth())}</text>`);
    parts.push(html`<text fg=${fg} bold=${bold}>${(marks ? " " : "") + item.label}</text>`);
    if (item.detail.length > 0) parts.push(html`<text fg=${palette.dim}>${"  " + item.detail}</text>`);
    return html`<box direction="row" bg=${bg}>${parts}</box>`;
  }

  private listRows(): TemplateResult[] {
    const out: TemplateResult[] = [];
    const items = this.visibleItems();
    const limit = this.rowLimit();
    const count = items.length;
    const max = Math.max(0, count - limit);
    if (this.top > max) this.top = max;
    if (this.top < 0) this.top = 0;
    const cursor = this.currentIndex(items);
    const numbers = this.numbersOf(items);
    const filter = this.filterLine();
    if (filter !== null) out.push(filter);
    if (this.top > 0) out.push(this.hint(glyphs.moreUp + " " + String(this.top) + " more"));
    const end = Math.min(count, this.top + limit);
    for (let i = this.top; i < end; i++) out.push(this.rowOf(items[i], i, cursor, numbers[i]));
    if (end < count) out.push(this.hint(glyphs.moreDown + " " + String(count - end) + " more"));
    return out;
  }

  private selectedLabel(): string {
    const items = this.items.value;
    if (this.multi.value) {
      const labels: string[] = [];
      for (const item of items) if (this.chosen.value.indexOf(item.value) >= 0) labels.push(item.label);
      return labels.join(", ");
    }
    for (const item of items) if (item.value === this.value.value) return item.label;
    return "";
  }

  private field(): TemplateResult {
    const label = this.selectedLabel();
    const empty = label.length === 0;
    const text = empty ? this.placeholder.value : label;
    return html`<box direction="row" @mousedown=${(e: MouseEvent) => this.fieldDown(e)}><text fg=${empty ? palette.dim : palette.paneText}>${text}</text><box flex=1></box><text fg=${palette.dim}>${this.open.value ? glyphs.selectOpen : glyphs.selectClosed}</text></box>`;
  }

  private contentWidth(): number {
    const items = this.visibleItems();
    let width = 0;
    for (let i = 0; i < items.length; i++) {
      let w = stringWidth(glyphs.cursor) + 1;
      if (this.numbered.value) w += 3;
      w += this.markWidth() + 1 + stringWidth(items[i].label);
      if (items[i].detail.length > 0) w += 2 + stringWidth(items[i].detail);
      if (w > width) width = w;
    }
    const filter = this.filter.value;
    if (this.filtering.value && stringWidth(filter) > width) width = stringWidth(filter);
    return width;
  }

  private dropdownLayer(): TemplateResult {
    const width = this.contentWidth() + 4;
    return html`<box layer backdrop layerX=${this.box.x} layerY=${this.box.y + 1} width=${width} padding=1 border borderStyle="cell" borderColor=${palette.border} bg=${palette.codeBg} shadow="#000000" @mousedown=${(e: MouseEvent) => this.layerDown(e)} @wheel=${(e: WheelEvent) => this.wheel(e)}>${this.listRows()}</box>`;
  }

  private listY(): number {
    return this.box.y + (this.filterLine() !== null ? 1 : 0) + (this.top > 0 ? 1 : 0);
  }

  private rowAt(e: MouseEvent): number {
    const row = e.y - this.listY();
    if (row < 0) return -1;
    const index = this.top + row;
    return index >= this.top && index < this.visibleItems().length ? index : -1;
  }

  private pick(index: number): void {
    const items = this.visibleItems();
    if (index < 0 || index >= items.length) return;
    const item = items[index];
    if (item.header || !item.enabled) {
      this.moveTo(index, items);
      return;
    }
    this.cursor.value = index;
    this.chooseAt(index, items);
    this.ensureVisible(index, items.length);
    if (this.mode.value === "dropdown" && !this.multi.value) this.setOpen(false);
  }

  private wheel(e: WheelEvent): void {
    e.consume();
    const count = this.visibleItems().length;
    const max = Math.max(0, count - this.rowLimit());
    const next = Math.max(0, Math.min(max, this.top + e.delta * 3));
    if (next === this.top) return;
    this.top = next;
    this.$requestUpdate();
  }

  private listDown(e: MouseEvent): void {
    const index = this.rowAt(e);
    if (index < 0) return;
    e.consume();
    this.pick(index);
  }

  private fieldDown(e: MouseEvent): void {
    e.consume();
    if (this.mode.value !== "dropdown") return;
    this.setOpen(!this.open.value);
  }

  private layerDown(e: MouseEvent): void {
    const layer = find(this.box, (el) => el instanceof TBox && el.layer);
    if (!(layer instanceof TBox)) return;
    const inside = e.x >= layer.x && e.x < layer.x + layer.w && e.y >= layer.y && e.y < layer.y + layer.h;
    if (inside) {
      const pad = layer.padding + (layer.border ? 1 : 0);
      const row = e.y - (layer.y + pad) - (this.top > 0 ? 1 : 0);
      const index = this.top + row;
      if (row >= 0 && index >= this.top && index < this.visibleItems().length) {
        e.consume();
        this.pick(index);
      }
      return;
    }
    e.consume();
    this.setOpen(false);
  }

  override render(): unknown {
    if (this.mode.value === "dropdown") return html`<box>${this.field()}${this.open.value ? this.dropdownLayer() : null}</box>`;
    return html`<box @mousedown=${(e: MouseEvent) => this.listDown(e)} @wheel=${(e: WheelEvent) => this.wheel(e)}>${this.listRows()}</box>`;
  }
}

define("tui-select", Select);
