/**
 * @file The shapes a measurement and a comparison answer. Every field is plain
 * JSON data, so a measurement can be written to a file and read back later.
 */

import type { FrameName, MetricName } from "./stats.ts";

/** The page size a run emulates. */
export interface Viewport {
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
}

/** One scripted step: what it is called and the script that runs it. */
export interface StepOptions {
  name: string;
  script: string;
  wait?: number;
}

/** What `measure` needs: a page, the steps to run, and how to run them. */
export interface MeasureOptions {
  url: string;
  steps: readonly StepOptions[];
  chromium?: string;
  viewport?: Partial<Viewport>;
  runs?: number;
  settle?: number;
  timeout?: number;
}

/** The performance counters at one checkpoint. */
export type Metrics = Record<MetricName, number>;

/** The navigation timing of the load, in milliseconds. */
export interface Timing {
  domContentLoaded: number | null;
  load: number | null;
  firstContentfulPaint: number | null;
}

/** The frame statistics of one step. */
export type FrameStats = Record<FrameName, number>;

/** What the load cost: its counters and its navigation timing. */
export interface LoadMeasurement {
  metrics: Metrics;
  timing: Timing;
}

/** What one step cost: the counters it moved and the frames it drew. */
export interface StepMeasurement {
  name: string;
  metrics: Metrics;
  frames: FrameStats;
}

/** One whole pass through the page. */
export interface RunMeasurement {
  load: LoadMeasurement;
  steps: StepMeasurement[];
}

/** The median of every run, with the runs themselves kept. */
export interface Measurement {
  url: string;
  viewport: Viewport;
  runs: number;
  load: LoadMeasurement;
  steps: StepMeasurement[];
  raw: RunMeasurement[];
}

/** One line of a comparison: a metric on a step before and after. */
export interface CompareRow {
  step: string;
  metric: string;
  before: number;
  after: number;
  change: number;
}
