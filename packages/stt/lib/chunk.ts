/**
 * @lightstart/stt/lib/chunk: split 16 kHz PCM into pieces a model can take,
 * each with the seconds it starts and ends at so a word's local time becomes
 * a time in the whole recording.
 */

import { TARGET_RATE } from "./audio.ts";
import type { AudioChunk, ChunkOptions } from "../types.ts";

const DEFAULT_CHUNK_SECONDS = 30;

/** Cut `pcm` into chunks of `chunkSeconds` sharing `overlapSeconds`; an empty input has no chunks. */
export const chunkPcm = (pcm: Float32Array, options: ChunkOptions = {}): AudioChunk[] => {
  if (pcm.length === 0) return [];
  const chunkSeconds = options.chunkSeconds ?? DEFAULT_CHUNK_SECONDS;
  if (!(chunkSeconds > 0)) throw new RangeError("chunkSeconds must be above zero");
  const overlapSeconds = options.overlapSeconds ?? 0;
  if (overlapSeconds < 0) throw new RangeError("overlapSeconds cannot be negative");
  const size = Math.max(1, Math.round(chunkSeconds * TARGET_RATE));
  const overlap = Math.min(size - 1, Math.round(overlapSeconds * TARGET_RATE));
  const step = Math.max(1, size - overlap);
  const chunks: AudioChunk[] = [];
  for (let start = 0; start < pcm.length; start += step) {
    const end = Math.min(pcm.length, start + size);
    chunks.push({
      pcm: pcm.slice(start, end),
      start: start / TARGET_RATE,
      end: end / TARGET_RATE,
    });
    if (end === pcm.length) break;
  }
  return chunks;
};
