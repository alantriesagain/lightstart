/**
 * @file The arithmetic behind a measurement: medians over runs, percentiles
 * over frame intervals, and the names of the counters a run records. Nothing
 * here touches a browser, so a caller can test it directly.
 */

/** The DevTools performance counters a checkpoint records. */
export const METRIC_NAMES = [
  "jsHeapUsedSize",
  "jsHeapTotalSize",
  "nodes",
  "documents",
  "layoutCount",
  "recalcStyleCount",
  "layoutDuration",
  "recalcStyleDuration",
  "scriptDuration",
  "taskDuration",
] as const;

/** A performance counter's name. */
export type MetricName = (typeof METRIC_NAMES)[number];

/** The numbers a frame recorder answers for one step. */
export const FRAME_NAMES = ["frames", "mean", "p95", "max", "longFrames"] as const;

/** A frame statistic's name. */
export type FrameName = (typeof FRAME_NAMES)[number];

/** The median of the numbers that are not null, or null when there are none. */
export const median = (values: readonly (number | null)[]): number | null => {
  const numbers = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value)).sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const middle = Math.floor(numbers.length / 2);
  if (numbers.length % 2 === 1) return numbers[middle];
  return (numbers[middle - 1] + numbers[middle]) / 2;
};

/** The `p` percentile (0 to 1) of a list, interpolating between neighbours. */
export const percentile = (values: readonly number[], p: number): number => {
  const numbers = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (numbers.length === 0) return 0;
  const position = Math.min(1, Math.max(0, p)) * (numbers.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return numbers[lower];
  return numbers[lower] + (numbers[upper] - numbers[lower]) * (position - lower);
};

/** Frames, mean, p95, max and long frames from the intervals between them. */
export const frameStats = (intervals: readonly number[]): Record<FrameName, number> => {
  const frames = intervals.length;
  if (frames === 0) return { frames: 0, mean: 0, p95: 0, max: 0, longFrames: 0 };
  const sum = intervals.reduce((total, interval) => total + interval, 0);
  return {
    frames,
    mean: sum / frames,
    p95: percentile(intervals, 0.95),
    max: Math.max(...intervals),
    longFrames: intervals.filter((interval) => interval > 50).length,
  };
};
