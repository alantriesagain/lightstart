/**
 * @file Chunking: pieces carry the seconds they cover, the last one is short,
 * an overlap moves the next start back, and an empty input has no chunks.
 */

import { done, eq, eqn, ok, throws } from "@lightstart/test/assert.ts";
import { TARGET_RATE } from "../lib/audio.ts";
import { chunkPcm } from "../lib/chunk.ts";

const pcm = new Float32Array(TARGET_RATE * 2.5);
const chunks = chunkPcm(pcm, { chunkSeconds: 1 });
eqn("2.5 seconds make three chunks", chunks.length, 3);
eqn("the first chunk is one second", chunks[0]?.pcm.length ?? -1, TARGET_RATE);
eqn("the last chunk is the remainder", chunks[2]?.pcm.length ?? -1, TARGET_RATE / 2);
eqn("the first chunk starts at zero", chunks[0]?.start ?? -1, 0);
eqn("the second chunk starts at one second", chunks[1]?.start ?? -1, 1);
eqn("the last chunk ends at 2.5 seconds", chunks[2]?.end ?? -1, 2.5);
eq("the default chunk is 30 seconds", String(chunkPcm(pcm)[0]?.pcm.length), String(pcm.length));

const overlapped = chunkPcm(pcm, { chunkSeconds: 1, overlapSeconds: 0.5 });
eqn("an overlap adds a chunk", overlapped.length, 4);
eqn("each overlapped start moves back by the overlap", overlapped[1]?.start ?? -1, 0.5);
eqn("an overlapped chunk still runs one second", overlapped[0]?.end ?? -1, 1);
eqn("the last overlapped chunk ends at the end", overlapped[3]?.end ?? -1, 2.5);

ok("an empty input has no chunks", chunkPcm(new Float32Array(0)).length === 0);
throws("a zero chunk is refused", () => chunkPcm(pcm, { chunkSeconds: 0 }), "above zero");
throws("a negative overlap is refused", () => chunkPcm(pcm, { overlapSeconds: -1 }), "negative");

done();
