/**
 * @file Comparing two measurements: rows line up by step and metric, the
 * change is the ratio after over before, and the table marks a regression
 * over its threshold, except for frame count where more is better.
 */

import assert from "node:assert/strict";
import test from "node:test";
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

test("compare lines up the load timing and every step metric", () => {
  const rows = compare(measurement(0.01, 60), measurement(0.02, 80));
  const timing = rows.find((row) => row.step === "load" && row.metric === "timing.load");
  assert.deepEqual(timing, { step: "load", metric: "timing.load", before: 200, after: 200, change: 0 });
  const script = rows.find((row) => row.step === "add" && row.metric === "metrics.scriptDuration");
  assert.deepEqual(script, { step: "add", metric: "metrics.scriptDuration", before: 0.01, after: 0.02, change: 1 });
});

test("compare skips a metric either side does not have", () => {
  const before = measurement(0.01, 60);
  const after = measurement(0.02, 80);
  before.load.timing.firstContentfulPaint = null;
  const rows = compare(before, after);
  assert.ok(!rows.some((row) => row.metric === "timing.firstContentfulPaint"));
});

test("a change over the threshold is a regression unless more is better", () => {
  const slower = compare(measurement(0.01, 60), measurement(0.02, 60)).find((row) => row.step === "add" && row.metric === "metrics.scriptDuration") as CompareRow;
  assert.equal(isRegression(slower), true);
  assert.equal(isRegression(slower, 1.5), false);
  const moreFrames = compare(measurement(0.01, 60), measurement(0.02, 90)).find((row) => row.metric === "frames.frames") as CompareRow;
  assert.equal(isRegression(moreFrames), false);
  const fewerFrames = compare(measurement(0.01, 60), measurement(0.02, 30)).find((row) => row.metric === "frames.frames") as CompareRow;
  assert.equal(isRegression(fewerFrames), true);
});

test("formatTable aligns the columns and marks a regression", () => {
  const rows = compare(measurement(0.01, 60), measurement(0.02, 80));
  const table = formatTable(rows);
  assert.match(table, /^STEP\s+METRIC\s+BEFORE\s+AFTER\s+CHANGE/m);
  assert.match(table, /add\s+metrics\.scriptDuration\s+0\.01\s+0\.02\s+\+100\.0% !/);
  assert.equal(formatTable(rows, { threshold: 2 }).includes("+100.0% !"), false);
});
