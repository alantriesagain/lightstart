// node-only
/**
 * @file The public transcription over a fake engine: chunks are offset into
 * the whole recording, words merge into segments, overlapping words are
 * dropped, progress reports the chunks, and an empty input calls no engine.
 */

import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { createStt } from "../index.ts";
import { TARGET_RATE } from "../lib/audio.ts";
import type { SttEngine, SttEngineTranscribeOptions, SttPrepareOptions, SttProgress, SttStatus } from "../types.ts";

const fakeEngine = (wordStarts: number[] = [0.05]) => {
  const progress: SttProgress[] = [];
  let calls = 0;
  let state: SttStatus = "idle";
  const engine: SttEngine = {
    id: "fake",
    status: () => state,
    async prepare({ onProgress }: SttPrepareOptions = {}) {
      onProgress?.({ stage: "download", pct: 50 });
      state = "ready";
      return { backend: "wasm" };
    },
    async transcribe(pcm: Float32Array, { onProgress }: SttEngineTranscribeOptions = {}) {
      const index = calls;
      calls += 1;
      onProgress?.({ stage: "transcribe", pct: 0 });
      const seconds = pcm.length / TARGET_RATE;
      return {
        text: `w${index}`,
        words: wordStarts.map((wordStart) => ({
          text: `w${index}`,
          start: wordStart,
          end: Math.min(seconds, wordStart + 0.1),
          confidence: null,
        })),
        backend: "wasm",
      };
    },
  };
  return { engine, progress, calls: () => calls };
};

const audio = new Float32Array(TARGET_RATE * 2.5);

{
  const fake = fakeEngine();
  const app = createStt(fake.engine);
  eq("the engine starts idle", app.status(), "idle");
  const prepared = await app.prepare({ onProgress: (event) => fake.progress.push(event) });
  eq("the prepared backend comes back", prepared.backend ?? "", "wasm");
  eq("the engine is ready after prepare", app.status(), "ready");
  eq("prepare progress arrives", fake.progress[0]?.stage ?? "", "download");
}

{
  const fake = fakeEngine();
  const app = createStt(fake.engine);
  const progress: SttProgress[] = [];
  const result = await app.transcribe(audio, {
    chunkSeconds: 1,
    language: "en",
    onProgress: (event) => progress.push(event),
  });
  eqn("three chunks call the engine three times", fake.calls(), 3);
  eqn("the duration is the audio length", result.duration, 2.5);
  eqn("a word from every chunk is kept", result.words.length, 3);
  eqn("the first word is at the recording's start", result.words[0]?.start ?? -1, 0.05);
  eqn("the second word adds its chunk offset", result.words[1]?.start ?? -1, 1.05);
  eqn("the third word adds its chunk offset", result.words[2]?.start ?? -1, 2.05);
  eq("the engine is named", result.engine, "fake");
  eq("the backend is named", result.backend ?? "", "wasm");
  eq("the language is kept", result.language ?? "", "en");
  eq("the text joins the segments", result.text, "w0 w1 w2");
  eqn("a silence makes three segments", result.segments.length, 3);

  const kept = progress.filter((event) => event.stage === "chunk").length;
  eqn("progress reports each chunk", kept, 3);
  eq("progress ends at 100", String(progress[progress.length - 1]?.pct), "100");
}

{
  const fake = fakeEngine();
  const app = createStt(fake.engine);
  const result = await app.transcribe(audio, { chunkSeconds: 1, gapSeconds: 2.5 });
  eqn("a wide gap merges the chunks into one segment", result.segments.length, 1);
  eq("the merged segment holds every word", result.text, "w0 w1 w2");
}

{
  const fake = fakeEngine([0.4, 0.9]);
  const app = createStt(fake.engine);
  const result = await app.transcribe(audio, { chunkSeconds: 1, overlapSeconds: 0.5 });
  eqn("a word repeated in the next chunk's overlap is dropped", result.words.length, 5);
  eqn("the first word is kept", result.words[0]?.start ?? -1, 0.4);
  eqn("the second word is kept", result.words[1]?.start ?? -1, 0.9);
  eqn("the next word after the overlap is kept", result.words[2]?.start ?? -1, 1.4);
  eqn("the last word after its overlap is kept", result.words[4]?.start ?? -1, 2.4);
}

{
  const fake = fakeEngine();
  const app = createStt(fake.engine);
  const result = await app.transcribe(new Float32Array(0));
  eqn("an empty input calls no engine", fake.calls(), 0);
  eqn("an empty input has no duration", result.duration, 0);
  eqn("an empty input has no segments", result.segments.length, 0);
  eq("an empty input has no text", result.text, "");
  ok("an empty input has no backend", result.backend === null);
}

done();
