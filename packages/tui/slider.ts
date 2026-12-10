/**
 * @file A slider: a value in a range, drawn as a label, a track with a knob and the formatted value.
 * The keys step by `step` (Page Up and Page Down by ten), Home and End go to the range's ends, and
 * a press or a drag on the track sets the value at that cell. A change emits `change`, a key change
 * or the end of a drag emits `commit`, and both reach `onChange` and `onCommit` for direct use.
 */
import { Line, View, define, html, lineTemplate, signal, stringWidth } from "@lightstart/light/native/tui";
import { FLUSH_AFTER, frames } from "@lightstart/light/native/tui";
import type { KeyEvent, MouseEvent, Signal } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { palette } from "./palette.ts";

export class Slider extends View {
  value = this.prop("value", 0);
  min = this.prop("min", 0);
  max = this.prop("max", 100);
  step = this.prop("step", 1);
  label = this.prop("label", "");
  disabled = this.prop("disabled", false);
  format: ((value: number) => string) | null;
  onChange: ((value: number) => void) | null;
  onCommit: ((value: number) => void) | null;
  cols: Signal<number>;
  private dragging: boolean;

  constructor() {
    super();
    this.format = null;
    this.onChange = null;
    this.onCommit = null;
    this.cols = signal(0);
    this.dragging = false;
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

  private formatValue(value: number): string {
    return this.format !== null ? this.format(value) : String(value);
  }

  private snap(value: number): number {
    const min = this.min.value;
    const max = this.max.value;
    let step = this.step.value;
    if (step <= 0) step = 1;
    let next = Math.round((value - min) / step) * step + min;
    if (next < min) next = min;
    if (next > max) next = max;
    return next;
  }

  private apply(next: number): boolean {
    const value = this.snap(next);
    if (value === this.value.value) return false;
    this.value.value = value;
    this.$emit("change", value);
    if (this.onChange !== null) this.onChange(value);
    return true;
  }

  private applyExact(next: number): boolean {
    const min = this.min.value;
    const max = this.max.value;
    const value = next < min ? min : next > max ? max : next;
    if (value === this.value.value) return false;
    this.value.value = value;
    this.$emit("change", value);
    if (this.onChange !== null) this.onChange(value);
    return true;
  }

  private commit(): void {
    const value = this.value.value;
    this.$emit("commit", value);
    if (this.onCommit !== null) this.onCommit(value);
  }

  private keyStep(delta: number): void {
    let step = this.step.value;
    if (step <= 0) step = 1;
    if (this.apply(this.value.value + delta * step)) this.commit();
  }

  key(e: KeyEvent): boolean {
    if (this.disabled.value) return false;
    switch (e.key) {
      case "left":
      case "down":
        this.keyStep(-1);
        return true;
      case "right":
      case "up":
        this.keyStep(1);
        return true;
      case "pageup":
        this.keyStep(10);
        return true;
      case "pagedown":
        this.keyStep(-10);
        return true;
      case "home":
        if (this.applyExact(this.min.value)) this.commit();
        return true;
      case "end":
        if (this.applyExact(this.max.value)) this.commit();
        return true;
      default:
        return false;
    }
  }

  private labelText(): string {
    return this.label.value.length > 0 ? this.label.value + " " : "";
  }

  private valueText(): string {
    return " " + this.formatValue(this.value.value);
  }

  private trackCells(): number {
    return Math.max(0, this.cols.value - stringWidth(this.labelText()) - stringWidth(this.valueText()));
  }

  private setCell(cell: number): void {
    const cells = this.trackCells();
    if (cells <= 0) return;
    const at = cell < 0 ? 0 : cell > cells - 1 ? cells - 1 : cell;
    const fraction = cells > 1 ? at / (cells - 1) : 0;
    const min = this.min.value;
    this.apply(min + fraction * (this.max.value - min));
  }

  private press(e: MouseEvent): void {
    if (this.disabled.value || e.button !== 0) return;
    const start = stringWidth(this.labelText());
    const rel = e.x - this.box.x - start;
    if (rel < 0 || rel >= this.trackCells()) return;
    this.dragging = true;
    this.setCell(rel);
  }

  private drag(e: MouseEvent): void {
    if (!this.dragging) return;
    this.setCell(e.x - this.box.x - stringWidth(this.labelText()));
  }

  private release(e: MouseEvent): void {
    if (!this.dragging) return;
    this.drag(e);
    this.dragging = false;
    this.commit();
  }

  override render(): unknown {
    const fraction = this.max.value === this.min.value ? 0 : (this.value.value - this.min.value) / (this.max.value - this.min.value);
    const clamped = fraction < 0 ? 0 : fraction > 1 ? 1 : fraction;
    const cells = this.trackCells();
    const disabled = this.disabled.value;
    const filledFg = disabled ? palette.dim : palette.link;
    const emptyFg = disabled ? palette.dim : palette.dim;
    const labelFg = disabled ? palette.dim : palette.paneText;
    let filled = 0;
    if (cells > 0) filled = Math.round(clamped * (cells - 1));
    const empty = cells > 0 ? cells - filled - 1 : 0;
    const line = new Line();
    const label = this.labelText();
    if (label.length > 0) line.add(label, labelFg);
    if (filled > 0) {
      const run = line.add(glyphs.sliderFilled.repeat(filled), filledFg);
      run.bold = !disabled;
    }
    if (cells > 0) line.add(glyphs.sliderKnob, filledFg);
    if (empty > 0) line.add(glyphs.sliderEmpty.repeat(empty), emptyFg);
    line.add(this.valueText(), labelFg);
    return html`<box direction="row" width=${this.cols.value} @mousedown=${(e: MouseEvent) => this.press(e)} @mousemove=${(e: MouseEvent) => this.drag(e)} @mouseup=${(e: MouseEvent) => this.release(e)}>${[lineTemplate(line, 0)]}</box>`;
  }
}

define("tui-slider", Slider);
