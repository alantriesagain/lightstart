/**
 * @lightstart/stt: local speech-to-text. One engine sits behind an interface;
 * `transcribe` decodes or takes 16 kHz PCM, cuts it into chunks, adds each
 * chunk's start to its words and merges the words into time-stamped segments.
 * The default engine runs in a module worker and loads its model there.
 */

import { TARGET_RATE, toPcm16k } from "./lib/audio.ts";
import { chunkPcm } from "./lib/chunk.ts";
import { mergeWords } from "./lib/segments.ts";
import { createWorkerEngine } from "./worker-engine.ts";
import type {
  Stt,
  SttAudio,
  SttEngine,
  SttOptions,
  SttPrepareOptions,
  SttPrepared,
  SttResult,
  SttSegment,
  SttStatus,
  SttWord,
} from "./types.ts";

const OVERLAP_SLACK = 1e-6;

const transcribeWith = (engine: SttEngine) =>
  async (audio: SttAudio, options: SttOptions = {}): Promise<SttResult> => {
    const pcm = await toPcm16k(audio);
    const duration = pcm.length / TARGET_RATE;
    const language = options.language ?? null;
    const overlapSeconds = options.overlapSeconds ?? 0;
    const chunks = chunkPcm(pcm, {
      chunkSeconds: options.chunkSeconds,
      overlapSeconds,
    });
    const words: SttWord[] = [];
    const loose: SttSegment[] = [];
    let backend: string | null = null;
    options.onProgress?.({ stage: "transcribe", pct: 0 });
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (chunk === undefined) continue;
      options.onProgress?.({
        stage: "chunk",
        chunk: index + 1,
        chunks: chunks.length,
        pct: Math.round((index / chunks.length) * 100),
      });
      const part = await engine.transcribe(chunk.pcm, {
        language: options.language,
        model: options.model,
        onProgress: options.onProgress,
      });
      backend = part.backend ?? backend;
      const inOverlap = (start: number): boolean =>
        index > 0 && start < chunk.start + overlapSeconds - OVERLAP_SLACK;
      const localWords = part.words ?? [];
      if (localWords.length > 0) {
        for (const word of localWords) {
          const start = chunk.start + word.start;
          if (inOverlap(start)) continue;
          words.push({ ...word, start, end: chunk.start + word.end });
        }
        continue;
      }
      if (part.segments !== undefined && part.segments.length > 0) {
        for (const segment of part.segments) {
          const start = chunk.start + segment.start;
          if (inOverlap(start)) continue;
          if (segment.words.length > 0) {
            for (const word of segment.words) {
              words.push({
                ...word,
                start: chunk.start + word.start,
                end: chunk.start + word.end,
              });
            }
          } else {
            loose.push({ ...segment, start, end: Math.min(duration, chunk.start + segment.end) });
          }
        }
        continue;
      }
      if (part.text.trim() !== "") {
        loose.push({ text: part.text.trim(), start: chunk.start, end: chunk.end, words: [] });
      }
    }
    const segments = [...mergeWords(words, { gapSeconds: options.gapSeconds }), ...loose].sort(
      (left, right) => left.start - right.start,
    );
    const text = segments
      .map((segment) => segment.text.trim())
      .filter((each) => each !== "")
      .join(" ");
    words.sort((left, right) => left.start - right.start);
    options.onProgress?.({ stage: "transcribe", pct: 100 });
    return { text, segments, words, duration, language, engine: engine.id, backend };
  };

/** Wrap an engine into the public surface; the engine may be a fake in a test. */
export const createStt = (engine: SttEngine): Stt => ({
  transcribe: transcribeWith(engine),
  prepare: (options: SttPrepareOptions = {}): Promise<SttPrepared> => engine.prepare(options),
  status: (): SttStatus => engine.status(),
});


const defaultStt = createStt(createWorkerEngine());

/** Transcribe audio with the default worker engine. */
export const transcribe: Stt["transcribe"] = (audio, options) => defaultStt.transcribe(audio, options);

/** Download and warm the default engine's model. */
export const prepare: Stt["prepare"] = (options) => defaultStt.prepare(options);

/** The default engine's readiness. */
export const status: Stt["status"] = () => defaultStt.status();

export { createWorkerEngine } from "./worker-engine.ts";
export { decodeToPcm16k, resample, TARGET_RATE, toPcm16k } from "./lib/audio.ts";
export { chunkPcm } from "./lib/chunk.ts";
export { mergeWords } from "./lib/segments.ts";

export type {
  AudioChunk,
  ChunkOptions,
  MergeOptions,
  Stt,
  SttAudio,
  SttEngine,
  SttEngineResult,
  SttEngineTranscribeOptions,
  SttOptions,
  SttPrepared,
  SttProgress,
  SttPrepareOptions,
  SttResult,
  SttSegment,
  SttStatus,
  SttWord,
} from "./types.ts";

export default defaultStt;
