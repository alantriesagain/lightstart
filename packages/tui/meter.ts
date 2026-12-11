/**
 * @file A meter: a horizontal bar for a fraction, a context window's use or a progress. Two forms: a
 * segmented bar of `▰` and `▱` (`segmentCells`, `segmentRuns`, no background), and a smooth bar with
 * eighth-cell precision (`meterCells`, `meterRuns`, full cells, one partial cell, the rest empty, all
 * on a track background so a partial cell reads right). `levelColor` picks the color by how full it
 * is. The view draws the segmented form by default, the smooth one with `variant="smooth"`, and adds
 * an optional label and percent.
 */
import { Line, Run, View, define, html, lineTemplate, signal, stringWidth } from "@lightstart/light/native/tui";
import { FLUSH_AFTER, frames } from "@lightstart/light/native/tui";
import type { KeyEvent, Signal } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { palette } from "./palette.ts";

class MeterShape {
  full: number;
  part: string;
  empty: number;

  constructor(full: number, part: string, empty: number) {
    this.full = full;
    this.part = part;
    this.empty = empty;
  }
}

const clampFraction = (fraction: number): number => (fraction < 0 ? 0 : fraction > 1 ? 1 : fraction);

const shapeOf = (fraction: number, cells: number): MeterShape => {
  if (cells <= 0) return new MeterShape(0, "", 0);
  const total = clampFraction(fraction) * cells;
  let full = Math.floor(total);
  const rest = total - full;
  let part = "";
  if (full < cells && rest > 0.001) {
    if (glyphs.meterParts.length > 0) {
      let at = Math.round(rest * 8) - 1;
      if (at < 0) at = 0;
      if (at > glyphs.meterParts.length - 1) at = glyphs.meterParts.length - 1;
      part = glyphs.meterParts[at];
    } else if (rest >= 0.5) {
      full++;
    }
  }
  if (full > cells) full = cells;
  const taken = full + (part.length > 0 ? 1 : 0);
  const empty = cells - taken;
  return new MeterShape(full, part, empty < 0 ? 0 : empty);
};

/** The bar as text: full cells, one partial cell and empty cells, `cells` long. */
export const meterCells = (fraction: number, cells: number): string => {
  const shape = shapeOf(fraction, cells);
  return glyphs.meterFull.repeat(shape.full) + shape.part + glyphs.meterEmpty.repeat(shape.empty);
};

/** The bar as runs in `fg` on `trackBg`, so the empty part of a partial cell shows the track. */
export const meterRuns = (fraction: number, cells: number, fg: string, trackBg: string): Run[] => {
  const shape = shapeOf(fraction, cells);
  const runs: Run[] = [];
  if (shape.full > 0) {
    const run = new Run(glyphs.meterFull.repeat(shape.full), fg);
    run.bg = trackBg;
    runs.push(run);
  }
  if (shape.part.length > 0) {
    const run = new Run(shape.part, fg);
    run.bg = trackBg;
    runs.push(run);
  }
  if (shape.empty > 0) {
    const run = new Run(glyphs.meterEmpty.repeat(shape.empty), "");
    run.bg = trackBg;
    runs.push(run);
  }
  return runs;
};

/** The segmented bar as text: `Math.round(fraction * cells)` filled cells, the rest empty, `cells` long. */
export const segmentCells = (fraction: number, cells: number): string => {
  const n = cells <= 0 ? 0 : Math.floor(cells);
  let filled = Math.round(clampFraction(fraction) * n);
  if (filled < 0) filled = 0;
  if (filled > n) filled = n;
  return glyphs.meterOn.repeat(filled) + glyphs.meterOff.repeat(n - filled);
};

/** The segmented bar as runs: the filled cells in `fg`, the empty cells in `emptyFg`, no background. */
export const segmentRuns = (fraction: number, cells: number, fg: string, emptyFg: string): Run[] => {
  const n = cells <= 0 ? 0 : Math.floor(cells);
  let filled = Math.round(clampFraction(fraction) * n);
  if (filled < 0) filled = 0;
  if (filled > n) filled = n;
  const empty = n - filled;
  const runs: Run[] = [];
  if (filled > 0) runs.push(new Run(glyphs.meterOn.repeat(filled), fg));
  if (empty > 0) runs.push(new Run(glyphs.meterOff.repeat(empty), emptyFg));
  return runs;
};

/** The color for a fraction: `palette.ok` below `warnAt`, `palette.warn` to `badAt`, `palette.bad` after. */
export const levelColor = (fraction: number, warnAt = 0.5, badAt = 0.8): string =>
  fraction >= badAt ? palette.bad : fraction >= warnAt ? palette.warn : palette.ok;

export class Meter extends View {
  value = this.prop("value", 0);
  min = this.prop("min", 0);
  max = this.prop("max", 100);
  label = this.prop("label", "");
  showValue = this.prop("showvalue", true);
  warnAt = this.prop("warnat", 0.5);
  badAt = this.prop("badat", 0.8);
  variant = this.prop("variant", "segments");
  disabled = this.prop("disabled", false);
  cols: Signal<number>;

  constructor() {
    super();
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

  private fraction(): number {
    const min = this.min.value;
    const max = this.max.value;
    if (max === min) return 0;
    return clampFraction((this.value.value - min) / (max - min));
  }

  key(_e: KeyEvent): boolean {
    return false;
  }

  override render(): unknown {
    const fraction = this.fraction();
    const disabled = this.disabled.value;
    const labelFg = disabled ? palette.dim : palette.paneText;
    const valueFg = palette.dim;
    const barFg = disabled ? palette.dim : levelColor(fraction, this.warnAt.value, this.badAt.value);
    const labelText = this.label.value.length > 0 ? this.label.value + " " : "";
    const valueText = this.showValue.value ? " " + String(Math.round(fraction * 100)) + "%" : "";
    const cells = Math.max(0, this.cols.value - stringWidth(labelText) - stringWidth(valueText));
    const line = new Line();
    if (labelText.length > 0) line.add(labelText, labelFg);
    const runs = this.variant.value === "smooth" ? meterRuns(fraction, cells, barFg, palette.track) : segmentRuns(fraction, cells, barFg, palette.dim);
    for (const run of runs) line.runs.push(run);
    if (valueText.length > 0) line.add(valueText, valueFg);
    return html`<box direction="row" width=${this.cols.value}>${[lineTemplate(line, 0)]}</box>`;
  }
}

define("tui-meter", Meter);
