/**
 * @file The pure statistics: a median ignoring nulls, percentiles that
 * interpolate, and frame statistics from a list of intervals.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { frameStats, median, percentile } from "../stats.ts";

test("median takes the middle and averages the two middle values", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([7]), 7);
});

test("median ignores null and non-finite values but not zero", () => {
  assert.equal(median([null, 0, 10]), 5);
  assert.equal(median([null, Number.NaN, Number.POSITIVE_INFINITY]), null);
  assert.equal(median([]), null);
});

test("percentile interpolates and clamps", () => {
  assert.equal(percentile([], 0.95), 0);
  assert.equal(percentile([4], 0.95), 4);
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(percentile([1, 2, 3, 4, 5], 1), 5);
  assert.equal(percentile([1, 2, 3, 4, 5], 0), 1);
  assert.equal(percentile([10, 20], 0.25), 12.5);
});

test("frameStats counts frames, mean, p95, max and the frames over 50 ms", () => {
  const stats = frameStats([16, 16, 100, 33]);
  assert.equal(stats.frames, 4);
  assert.equal(stats.mean, 41.25);
  assert.equal(stats.max, 100);
  assert.equal(stats.longFrames, 1);
  assert.ok(stats.p95 > 75 && stats.p95 < 100);
});

test("frameStats of no intervals is all zeroes", () => {
  assert.deepEqual(frameStats([]), { frames: 0, mean: 0, p95: 0, max: 0, longFrames: 0 });
});
