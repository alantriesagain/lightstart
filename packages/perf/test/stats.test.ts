/**
 * @file The pure statistics: a median ignoring nulls, percentiles that
 * interpolate, and frame statistics from a list of intervals.
 */

import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { frameStats, median, percentile } from "../stats.ts";

const shown = (value: number | null): string => String(value);

eq("median takes the middle", shown(median([3, 1, 2])), "2");
eq("median averages the two middle values", shown(median([4, 1, 3, 2])), "2.5");
eq("median of one value is that value", shown(median([7])), "7");

eq("median ignores null but not zero", shown(median([null, 0, 10])), "5");
eq("median ignores values that are not finite", shown(median([null, Number.NaN, Number.POSITIVE_INFINITY])), "null");
eq("median of nothing is null", shown(median([])), "null");

eqn("percentile of nothing is zero", percentile([], 0.95), 0);
eqn("percentile of one value is that value", percentile([4], 0.95), 4);
eqn("percentile takes the middle", percentile([1, 2, 3, 4, 5], 0.5), 3);
eqn("percentile clamps to the last", percentile([1, 2, 3, 4, 5], 1), 5);
eqn("percentile clamps to the first", percentile([1, 2, 3, 4, 5], 0), 1);
eqn("percentile interpolates", percentile([10, 20], 0.25), 12.5);

const stats = frameStats([16, 16, 100, 33]);
eqn("frameStats counts the frames", stats.frames, 4);
eqn("frameStats averages them", stats.mean, 41.25);
eqn("frameStats keeps the longest", stats.max, 100);
eqn("frameStats counts the frames over 50 ms", stats.longFrames, 1);
ok("frameStats interpolates the p95", stats.p95 > 75 && stats.p95 < 100);
eq("frameStats of no intervals is all zeroes", JSON.stringify(frameStats([])), '{"frames":0,"mean":0,"p95":0,"max":0,"longFrames":0}');

done();
