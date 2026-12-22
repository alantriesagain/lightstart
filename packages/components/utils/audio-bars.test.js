import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { barsOf, spoken } from "./audio-bars.js";

describe("the bars of a sound", () => {
  it("keeps the loudest of what each bar covers, against the loudest of all", () => {
    assert.deepEqual(barsOf([0, 50, 100, 10], 2), [0.5, 1]);
    assert.deepEqual(barsOf([10, 100], 4), [0.12, 0.12, 1, 1]);
  });

  it("is level without levels, or with ones that say nothing", () => {
    assert.deepEqual(barsOf([], 3), [0.12, 0.12, 0.12]);
    assert.deepEqual(barsOf([0, Number.NaN, -4], 3), [0.12, 0.12, 0.12]);
  });

  it("says seconds as a clock does", () => {
    assert.deepEqual([0, 7.9, 750, 3723, Number.NaN, Infinity].map(spoken), ["0:00", "0:07", "12:30", "1:02:03", "0:00", "0:00"]);
  });
});
