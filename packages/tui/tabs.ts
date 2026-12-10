/**
 * @file A row of tabs: a strip (`label` tabs) or a segmented toggle. Each tab carries a badge, a
 * done mark and an optional close mark; the active tab is filled and bold. When the tabs are wider
 * than the row, the tabs around the active one are hidden and counted at the edges, and a press on
 * an edge count steps one tab that way. The keys move over the enabled tabs (wrapping), Home and End
 * go to the first and last, and a press changes the active tab or closes a closable one.
 */
import { Line, View, define, html, lineTemplate, signal, stringWidth } from "@lightstart/light/native/tui";
import { FLUSH_AFTER, frames } from "@lightstart/light/native/tui";
import type { KeyEvent, MouseEvent, Signal, TemplateResult } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { firstEnabled, stepIndex } from "./navigation.ts";
import { palette } from "./palette.ts";

/** One tab: its value, its label, and the marks it may carry. */
export class TabItem {
  value: string;
  label: string;
  badge: string;
  closable: boolean;
  enabled: boolean;
  done: boolean;

  constructor(value: string, label: string, badge = "", closable = false, enabled = true, done = false) {
    this.value = value;
    this.label = label;
    this.badge = badge;
    this.closable = closable;
    this.enabled = enabled;
    this.done = done;
  }
}

/** A visible tab in a laid-out row: its index, its cells, and its close mark's x (-1 for none). */
export class TabSlot {
  index: number;
  x: number;
  width: number;
  closeX: number;

  constructor(index: number, x: number, width: number, closeX: number) {
    this.index = index;
    this.x = x;
    this.width = width;
    this.closeX = closeX;
  }
}

/** A laid-out row: the visible tabs, how many are hidden each side, and the edge counts' cells. */
export class TabsLayout {
  slots: TabSlot[];
  hiddenLeft: number;
  hiddenRight: number;
  leftX: number;
  leftWidth: number;
  rightX: number;
  rightWidth: number;

  constructor() {
    this.slots = [];
    this.hiddenLeft = 0;
    this.hiddenRight = 0;
    this.leftX = -1;
    this.leftWidth = 0;
    this.rightX = -1;
    this.rightWidth = 0;
  }
}

/** The text a tab draws: a leading space, its done mark, label, badge and close mark. */
export const tabText = (item: TabItem): string => {
  let text = " " + (item.done ? glyphs.chosen + " " : "") + item.label;
  if (item.badge.length > 0) text += " " + item.badge;
  if (item.closable) text += " " + glyphs.close;
  else text += " ";
  return text;
};

const tabWidth = (item: TabItem): number => stringWidth(tabText(item));

const leftMark = (count: number): string => glyphs.moreLeft + String(count);
const rightMark = (count: number): string => String(count) + glyphs.moreRight;

/**
 * Lay out `items` in `width` cells, keeping the active tab fully visible and hiding the tabs around
 * it when they do not fit. The active index is clamped into the list. Edge counts take their cells
 * from the row. Answers the visible tabs and the hidden counts, for drawing and for hit-testing.
 */
export const layoutTabs = (items: TabItem[], activeIndex: number, width: number, variant: string): TabsLayout => {
  const out = new TabsLayout();
  const count = items.length;
  if (count === 0 || width <= 0) return out;
  const widths: number[] = [];
  for (const item of items) widths.push(tabWidth(item));
  const sep = variant === "segmented" ? 1 : 0;
  const fits = (lo: number, hi: number): boolean => {
    let used = 0;
    for (let i = lo; i <= hi; i++) used += widths[i];
    used += sep * (hi - lo);
    if (lo > 0) used += stringWidth(leftMark(lo));
    if (hi < count - 1) used += stringWidth(rightMark(count - 1 - hi));
    return used <= width;
  };
  const active = activeIndex < 0 || activeIndex >= count ? 0 : activeIndex;
  let lo = active;
  let hi = active;
  let grew = true;
  while (grew) {
    grew = false;
    if (hi + 1 < count && fits(lo, hi + 1)) {
      hi++;
      grew = true;
    } else if (lo - 1 >= 0 && fits(lo - 1, hi)) {
      lo--;
      grew = true;
    }
  }
  out.hiddenLeft = lo;
  out.hiddenRight = count - 1 - hi;
  out.leftWidth = lo > 0 ? stringWidth(leftMark(lo)) : 0;
  out.rightWidth = hi < count - 1 ? stringWidth(rightMark(count - 1 - hi)) : 0;
  out.leftX = lo > 0 ? 0 : -1;
  out.rightX = hi < count - 1 ? width - out.rightWidth : -1;
  let x = out.leftWidth;
  for (let i = lo; i <= hi; i++) {
    if (i > lo && sep > 0) x += sep;
    const w = widths[i];
    const closeX = items[i].closable ? x + w - 1 : -1;
    out.slots.push(new TabSlot(i, x, w, closeX));
    x += w;
  }
  return out;
};

export class Tabs extends View {
  items = this.prop("items", [] as TabItem[]);
  active = this.prop("active", "");
  variant = this.prop("variant", "strip");
  disabled = this.prop("disabled", false);
  onChange: ((value: string) => void) | null;
  onClose: ((value: string) => void) | null;
  cols: Signal<number>;

  constructor() {
    super();
    this.onChange = null;
    this.onClose = null;
    this.cols = signal(0);
  }

  override connected(): void {
    this.$own(frames.onFlush(() => this.measure(), FLUSH_AFTER));
  }

  private measure(): void {
    const w = this.box.w;
    if (w === this.cols.value) return;
    this.cols.value = w;
    this.$requestUpdate();
  }

  private indexOf(items: TabItem[], value: string): number {
    for (let i = 0; i < items.length; i++) if (items[i].value === value) return i;
    return -1;
  }

  private step(delta: number): void {
    const items = this.items.value;
    if (items.length === 0 || this.disabled.value) return;
    const enabled: boolean[] = [];
    for (const item of items) enabled.push(item.enabled);
    const at = this.indexOf(items, this.active.value);
    const next = stepIndex(at, delta, items.length, true, enabled);
    if (next < 0 || next === at) return;
    this.changeTo(items[next].value);
  }

  private changeTo(value: string): void {
    if (this.active.value === value) return;
    this.active.value = value;
    this.$emit("change", value);
    if (this.onChange !== null) this.onChange(value);
  }

  private close(item: TabItem): void {
    this.$emit("close", item.value);
    if (this.onClose !== null) this.onClose(item.value);
  }

  key(e: KeyEvent): boolean {
    if (this.disabled.value) return false;
    const items = this.items.value;
    const enabled: boolean[] = [];
    for (const item of items) enabled.push(item.enabled);
    switch (e.key) {
      case "left":
        this.step(-1);
        return true;
      case "right":
        this.step(1);
        return true;
      case "home": {
        const at = firstEnabled(0, 1, items.length, enabled);
        if (at >= 0) this.changeTo(items[at].value);
        return true;
      }
      case "end": {
        const at = firstEnabled(items.length - 1, -1, items.length, enabled);
        if (at >= 0) this.changeTo(items[at].value);
        return true;
      }
      default:
        return false;
    }
  }

  private tabDown(index: number, closeX: number, e: MouseEvent): void {
    if (this.disabled.value || e.button !== 0) return;
    const item = this.items.value[index];
    if (item === undefined || !item.enabled) return;
    const rel = e.x - this.box.x;
    if (closeX >= 0 && rel === closeX) {
      if (item.closable) this.close(item);
      return;
    }
    this.changeTo(item.value);
  }

  private tabLine(item: TabItem, on: boolean): Line {
    const disabled = this.disabled.value || !item.enabled;
    const fg = disabled ? palette.dim : on ? palette.paneText : palette.dim;
    const bold = on && !disabled;
    const line = new Line();
    const prefix = line.add(" ", fg);
    prefix.bold = bold;
    if (item.done) {
      const mark = line.add(glyphs.chosen + " ", fg);
      mark.bold = bold;
    }
    const label = line.add(item.label, fg);
    label.bold = bold;
    if (item.badge.length > 0) {
      const badge = line.add(" " + item.badge, palette.dim);
      badge.bold = bold;
    }
    if (item.closable) {
      const x = line.add(" " + glyphs.close, fg);
      x.bold = bold;
    } else {
      const x = line.add(" ", fg);
      x.bold = bold;
    }
    return line;
  }

  override render(): unknown {
    const width = this.cols.value;
    if (width <= 0) return html`<box direction="row"></box>`;
    const items = this.items.value;
    const activeIndex = this.indexOf(items, this.active.value);
    const layout = layoutTabs(items, activeIndex, width, this.variant.value);
    const parts: TemplateResult[] = [];
    if (layout.hiddenLeft > 0) parts.push(this.mark(layout.leftWidth, leftMark(layout.hiddenLeft), -1));
    const segmented = this.variant.value === "segmented";
    for (let s = 0; s < layout.slots.length; s++) {
      const slot = layout.slots[s];
      const item = items[slot.index];
      const on = slot.index === activeIndex;
      if (segmented && s > 0) parts.push(html`<box width=1><text fg=${palette.dim}>${glyphs.separator}</text></box>`);
      const bg = this.disabled.value ? "" : segmented ? (on ? palette.selectedBg : "") : on ? palette.shownBg : "";
      const line = this.tabLine(item, on);
      parts.push(
        html`<box width=${slot.width} bg=${bg} @mousedown=${(e: MouseEvent) => this.tabDown(slot.index, slot.closeX, e)}>${[lineTemplate(line, 0)]}</box>`,
      );
    }
    if (layout.hiddenRight > 0) {
      parts.push(html`<box flex=1></box>`);
      parts.push(this.mark(layout.rightWidth, rightMark(layout.hiddenRight), 1));
    }
    return html`<box direction="row" width=${width}>${parts}</box>`;
  }

  private mark(width: number, text: string, delta: number): TemplateResult {
    return html`<box width=${width} @mousedown=${(e: MouseEvent) => this.markDown(delta, e)}><text fg=${palette.dim}>${text}</text></box>`;
  }

  private markDown(delta: number, e: MouseEvent): void {
    if (this.disabled.value || e.button !== 0) return;
    this.step(delta);
  }
}

define("tui-tabs", Tabs);
