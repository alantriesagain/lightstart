/**
 * @file Comparing two measurements: rows line up by step and metric, the
 * change is the ratio after over before, and the table marks a regression
 * over its threshold, except for frame count where more is better.
 */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { compare, formatTable, isRegression } from "../compare.ts";
import { METRIC_NAMES } from "../stats.ts";
import type { CompareRow, FrameStats, Measurement, Metrics } from "../types.ts";

const metrics = (overrides: Partial<Metrics> = {}): Metrics => {
  const answer = {} as Metrics;
  for (const name of METRIC_NAMES) answer[name] = overrides[name] ?? 0;
  return answer;
};

const frames = (overrides: Partial<FrameStats> = {}): FrameStats => ({
  frames: overrides.frames ?? 60,
  mean: overrides.mean ?? 16,
  p95: overrides.p95 ?? 20,
  max: overrides.max ?? 40,
  longFrames: overrides.longFrames ?? 0,
});

const measurement = (scriptDuration: number, count: number): Measurement => ({
  url: "http://example.test/",
  viewport: { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
  runs: 3,
  load: {
    metrics: metrics({ nodes: 10 }),
    timing: { domContentLoaded: 100, load: 200, firstContentfulPaint: 50 },
  },
  steps: [
    {
      name: "add",
      metrics: metrics({ scriptDuration }),
      frames: frames({ frames: count }),
    },
  ],
  raw: [],
});

const rowText = (row: CompareRow | undefined): string => (row === undefined ? "none" : [row.step, row.metric, String(row.before), String(row.after), String(row.change)].join(" "));
const rowOf = (rows: CompareRow[], step: string, metric: string): CompareRow | undefined => rows.find((row) => row.step === step && row.metric === metric);
const regresses = (row: CompareRow | undefined, threshold?: number): boolean => row !== undefined && isRegression(row, threshold);

const rows = compare(measurement(0.01, 60), measurement(0.02, 80));
eq("compare lines up the load timing", rowText(rowOf(rows, "load", "timing.load")), "load timing.load 200 200 0");
eq("compare lines up every step metric", rowText(rowOf(rows, "add", "metrics.scriptDuration")), "add metrics.scriptDuration 0.01 0.02 1");

const unpainted = measurement(0.01, 60);
unpainted.load.timing.firstContentfulPaint = null;
ok("compare skips a metric either side does not have", !compare(unpainted, measurement(0.02, 80)).some((row) => row.metric === "timing.firstContentfulPaint"));

const slower = rowOf(compare(measurement(0.01, 60), measurement(0.02, 60)), "add", "metrics.scriptDuration");
ok("a change over the threshold is a regression", regresses(slower));
ok("a change under a raised threshold is not", slower !== undefined && !regresses(slower, 1.5));
const moreFrames = rowOf(compare(measurement(0.01, 60), measurement(0.02, 90)), "add", "frames.frames");
ok("more frames is not a regression", moreFrames !== undefined && !regresses(moreFrames));
const fewerFrames = rowOf(compare(measurement(0.01, 60), measurement(0.02, 30)), "add", "frames.frames");
ok("fewer frames is one", regresses(fewerFrames));

const table = formatTable(rows);
ok("formatTable heads its columns", /^STEP\s+METRIC\s+BEFORE\s+AFTER\s+CHANGE/m.test(table));
ok("formatTable marks a regression", /add\s+metrics\.scriptDuration\s+0\.01\s+0\.02\s+\+100\.0% !/.test(table));
ok("formatTable leaves the mark out under the threshold", !formatTable(rows, { threshold: 2 }).includes("+100.0% !"));

done();
