/**
 * @file Resampling to 16 kHz: the length follows the rate ratio, samples
 * interpolate, and a rate of zero is refused.
 */

import { done, eqn, ok, throws } from "@lightstart/test/assert.ts";
import { resample } from "../lib/audio.ts";

const input = new Float32Array([0, 0.5, 1, 1.5]);

const halved = resample(input, 32000, 16000);
eqn("halving the rate halves the samples", halved.length, 2);
eqn("the first sample is kept", halved[0] ?? -1, 0);
eqn("the middle sample is interpolated", halved[1] ?? -1, 1);

const doubled = resample(input, 8000, 16000);
eqn("doubling the rate doubles the samples", doubled.length, 8);
eqn("the first sample is kept when doubling", doubled[0] ?? -1, 0);

ok("the same rate answers the same array", resample(input, 16000) === input);
eqn("empty PCM stays empty", resample(new Float32Array(0), 48000).length, 0);
throws("a zero rate is refused", () => resample(input, 0), "above zero");

done();
