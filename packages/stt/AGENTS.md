# Working on @lightstart/stt

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | The public surface: the default `transcribe`, `prepare` and `status`, `createStt`, and the re-exported helpers and types |
| `types.ts` | The public types: `SttAudio`, `SttWord`, `SttSegment`, `SttResult`, `SttProgress`, `SttStatus`, `SttEngine` and the option shapes |
| `worker-engine.ts` | `createWorkerEngine`: the page side of the worker over `@lightstart/rpc` |
| `worker.ts` | The module worker entry; it serves one engine |
| `worker/handlers.ts` | `createSttHandlers`: `prepare` and `transcribe` over any `SttEngine` |
| `engines/transformers.ts` | The Transformers.js engine: Parakeet and Whisper, WebGPU then WASM |
| `lib/audio.ts` | `resample`, `decodeToPcm16k`, `toPcm16k`, `TARGET_RATE` |
| `lib/chunk.ts` | `chunkPcm` and the `AudioChunk` shape |
| `lib/segments.ts` | `mergeWords` |
| `tags.json` | An empty tag table; the `light` field is what makes the package's dependencies join an app's importmap |
| `test/` | Plain scripts on `@lightstart/test/assert.ts` |

## Rules the sources keep

- TypeScript with erasable syntax; no `enum`, `namespace`, parameter properties or decorators.
- No `any`, in TypeScript or JSDoc. Narrow `unknown` with `typeof`, `instanceof` or `Array.isArray`.
- Comments are a module header and doc comments on exported symbols, nothing else.
- Everything is at 16 kHz. `chunkPcm` carries each piece's start and end in seconds; an engine's word times are relative to its piece, and `createStt` adds the piece's start.
- The engine is an interface. `lib/` and `worker/handlers.ts` never import Transformers.js, so a fake engine runs the same path in a test with no model download.
- The worker imports `@huggingface/transformers` and `onnxruntime-web` as ordinary package imports; `package.json` declares them with exact versions and marks the package with `light.tags`, so light's importmap follows them.
- Model ids and the WebGPU-then-WASM fallback live in `engines/transformers.ts`; no CDN URL is written in the sources.

## Contracts others depend on

| Contract | Who relies on it |
|---|---|
| `transcribe(audio, options)`, `prepare(options)`, `status()` and the `SttResult` shape | an app recording and transcribing |
| `createStt(engine)` and the `SttEngine` interface | an app pointing at its own engine, and the tests |
| `createWorkerEngine({ engine, model, spawn })` | an app choosing Whisper or its own worker URL |
| `@lightstart/stt/worker` and the `prepare` / `transcribe` request names | the generated app and the page engine |
| `chunkPcm`, `mergeWords`, `resample` | a caller that already has PCM and wants the same pieces and segments |

## Gates

From the repository root:

```bash
light test @lightstart/stt
light typecheck @lightstart/stt
npx eslint packages/stt
```
