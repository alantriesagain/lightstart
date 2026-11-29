# @lightstart/stt

Local speech-to-text: one API over an engine, a module worker that loads and
runs the model, time-stamped words and segments, and progress while the model
downloads. Nothing is sent to a server; the model runs on the page.

```js
import { transcribe, prepare, status } from "@lightstart/stt";

status();                                  // "idle" until a model loads
await prepare({ onProgress: (event) => console.log(event.stage, event.pct) });
const result = await transcribe(recording, { language: "en" });

result.text;                               // "hello world again"
result.words;                              // [{ text, start, end, confidence }, ...]
result.segments;                           // [{ text, start, end, words }, ...]
result.duration;                           // seconds
result.backend;                            // "webgpu" or "wasm"
```

`audio` is a `Float32Array` at 16 kHz, a `Blob` of encoded audio, or an
`ArrayBuffer` of it. A `Blob` or `ArrayBuffer` goes through the platform's
`AudioContext` and is rendered to mono at 16 kHz; a `Float32Array` is taken as
already there.

## The API

| Call | What it does |
|---|---|
| `transcribe(audio, options?)` | Decode, chunk, run every chunk through the engine, add each chunk's start to its words, and merge the words into segments |
| `prepare(options?)` | Download and warm the engine's model; `status()` is `"ready"` afterwards |
| `status()` | `"idle"`, `"loading"`, `"ready"`, `"error"`, or `"unavailable"` where there is no `Worker` |

`transcribe` options:

| Option | Default | What it is |
|---|---|---|
| `language` | none | A language hint; Whisper reads it, Parakeet ignores it |
| `model` | the engine's default | A model id to point the engine at |
| `onProgress` | none | A function that receives every `SttProgress` |
| `chunkSeconds` | `30` | How many seconds one engine call sees |
| `overlapSeconds` | `0` | How many seconds neighbouring chunks share |
| `gapSeconds` | `0.8` | How long a silence, or a sentence end, may be before a new segment starts |

A progress report has a `stage` (`"download"`, `"retry"`, `"transcribe"`, or
`"chunk"`), and what that stage knows: `file`, `loaded`, `total`, `pct`,
`message`, `chunk`, `chunks`.

## Engines

The default engine is `parakeet`
(`onnx-community/parakeet-tdt-0.6b-v3`). It tries WebGPU first and falls back
to WASM, reporting the fallback as a `"retry"` progress stage. Whisper is the
other model family, with word timestamps:

```js
import { createStt, createWorkerEngine } from "@lightstart/stt";

const whisper = createStt(createWorkerEngine({ engine: "whisper" }));
const result = await whisper.transcribe(recording, {
  model: "onnx-community/whisper-small_timestamped",
});
```

Whisper's models are `onnx-community/whisper-tiny_timestamped`,
`onnx-community/whisper-base_timestamped` (the default) and
`onnx-community/whisper-small_timestamped`. Whisper's word timestamps become
`words`; Parakeet's Transformers.js pipeline answers text, so its words are
left empty and each chunk becomes one segment with the chunk's times.

An engine is three methods, so a test or another provider only has to answer
those:

```ts
interface SttEngine {
  id: string;
  status(): SttStatus;
  prepare(options?: SttPrepareOptions): Promise<SttPrepared>;
  transcribe(pcm: Float32Array, options?: SttEngineTranscribeOptions): Promise<SttEngineResult>;
}
```

`SttEngineResult.words` and `.segments` carry times relative to the PCM the
engine was given; `createStt` adds the chunk's start. An engine that answers
only `text` still transcribes: the chunk becomes one segment with no words.

## The worker

The default engine is a module worker. The worker serves `prepare` and
`transcribe` through `@lightstart/rpc`'s `serve`, and the page sends them
through `client`; progress frames arrive before the answer, and PCM moves by
transfer. The worker file is `worker.ts`, exported as `@lightstart/stt/worker`.

```js
const engine = createWorkerEngine({ spawn: () => new Worker(myWorkerUrl, { type: "module" }) });
```

`createWorkerEngine` spawns its worker on the first `prepare` or
`transcribe`, not when the module loads. The worker imports
`@huggingface/transformers` and `onnxruntime-web` as ordinary packages; a
light app's importmap serves them because this package declares a `light`
field, so its dependencies join the page's map.

## What ships

| File | What it holds |
|---|---|
| `index.ts` | The public surface, `createStt`, and the default engine's `transcribe`, `prepare` and `status` |
| `types.ts` | The public types |
| `worker-engine.ts` | The page side of the worker: `createWorkerEngine` |
| `worker.ts` | The module worker entry: one engine over `@lightstart/rpc` |
| `worker/handlers.ts` | The worker's `prepare` and `transcribe` handlers over any engine |
| `engines/transformers.ts` | The Transformers.js engine: Parakeet, Whisper, WebGPU then WASM |
| `lib/audio.ts` | `resample`, `decodeToPcm16k`, `toPcm16k` |
| `lib/chunk.ts` | `chunkPcm`: pieces with their seconds |
| `lib/segments.ts` | `mergeWords`: words into segments |

The helpers are exported too, for a caller that already has PCM and wants the
same chunking and merging without the default engine.

## Dependencies

| Package | Version |
|---|---|
| `@huggingface/transformers` | `3.8.1` |
| `onnxruntime-web` | `1.22.0-dev.20250409-89f8206ba4` |
| `onnxruntime-common` | `1.22.0-dev.20250409-89f8206ba4` |

The model weights are downloaded from Hugging Face on `prepare` (or the first
`transcribe`) and cached by the browser. A test does not download a model: it
passes a fake `SttEngine` to `createStt`.

## Tests

```bash
light test @lightstart/stt
```

The tests cover resampling, chunking with and without overlap, merging words
into segments, the whole `createStt` path over a fake engine (offsets, merged
segments, dropped overlap, progress, empty audio), and the worker handlers
over a real `MessageChannel`. None of them loads a model.
