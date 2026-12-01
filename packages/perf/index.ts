/**
 * @file @lightstart/perf: measure a web app in headless Chromium and compare
 * two measurements. `measure` drives the page over the DevTools protocol with
 * no dependencies, `compare` lines up the same steps before and after a change,
 * and `formatTable` prints the result.
 */

export { measure } from "./measure.ts";
export { compare, formatTable, isRegression } from "./compare.ts";
export { frameStats, FRAME_NAMES, median, METRIC_NAMES, percentile } from "./stats.ts";
export type { FrameName, MetricName } from "./stats.ts";
export type {
  CompareRow,
  FrameStats,
  LoadMeasurement,
  MeasureOptions,
  Measurement,
  Metrics,
  RunMeasurement,
  StepMeasurement,
  StepOptions,
  Timing,
  Viewport,
} from "./types.ts";
