/**
 * @file Compare two measurements of the same page and steps: a row per metric
 * with the value before, the value after and the ratio between them, and a
 * table that marks a regression over a threshold.
 */

import { FRAME_NAMES, METRIC_NAMES } from "./stats.ts";
import type { CompareRow, Measurement } from "./types.ts";

const HIGHER_IS_BETTER = new Set(["frames.frames"]);

const add = (rows: CompareRow[], step: string, metric: string, before: number | null, after: number | null): void => {
  if (before === null || after === null) return;
  const change = before === 0 ? (after === 0 ? 0 : Number.POSITIVE_INFINITY) : (after - before) / before;
  rows.push({ step, metric, before, after, change });
};

/**
 * Compare `before` and `after`, two measurements of the same page and steps,
 * answering a row for every metric both have.
 */
export const compare = (before: Measurement, after: Measurement): CompareRow[] => {
  const rows: CompareRow[] = [];
  add(rows, "load", "timing.domContentLoaded", before.load.timing.domContentLoaded, after.load.timing.domContentLoaded);
  add(rows, "load", "timing.load", before.load.timing.load, after.load.timing.load);
  add(rows, "load", "timing.firstContentfulPaint", before.load.timing.firstContentfulPaint, after.load.timing.firstContentfulPaint);
  for (const name of METRIC_NAMES) add(rows, "load", `metrics.${name}`, before.load.metrics[name], after.load.metrics[name]);

  const earlier = new Map(before.steps.map((step) => [step.name, step]));
  for (const step of after.steps) {
    const old = earlier.get(step.name);
    if (!old) continue;
    for (const name of METRIC_NAMES) add(rows, step.name, `metrics.${name}`, old.metrics[name], step.metrics[name]);
    for (const name of FRAME_NAMES) add(rows, step.name, `frames.${name}`, old.frames[name], step.frames[name]);
  }
  return rows;
};

/** Whether `row` is a regression at `threshold`, where a ratio of 0.1 is 10 %. */
export const isRegression = (row: CompareRow, threshold = 0.1): boolean => {
  if (HIGHER_IS_BETTER.has(row.metric)) return row.change < -threshold;
  return row.change > threshold;
};

const round = (value: number): string => {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(4)));
};

const changeText = (change: number, regression: boolean): string => {
  const text = Number.isFinite(change) ? `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)}%` : change > 0 ? "+inf" : "-inf";
  return regression ? `${text} !` : text;
};

/**
 * Render rows as aligned text. A regression over `threshold` (0.1, or 10 % by
 * default) is marked with `!`.
 */
export const formatTable = (rows: readonly CompareRow[], options: { threshold?: number } = {}): string => {
  const threshold = options.threshold ?? 0.1;
  const header = ["STEP", "METRIC", "BEFORE", "AFTER", "CHANGE"];
  const body = rows.map((row) => [
    row.step,
    row.metric,
    round(row.before),
    round(row.after),
    changeText(row.change, isRegression(row, threshold)),
  ]);
  const all = [header, ...body];
  const widths = header.map((_, column) => Math.max(...all.map((cells) => cells[column].length)));
  const line = (cells: readonly string[]): string => cells.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd();
  return [line(header), line(widths.map((width) => "-".repeat(width))), ...body.map(line)].join("\n");
};
