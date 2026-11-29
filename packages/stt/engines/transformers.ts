/**
 * @lightstart/stt/engines/transformers: the speech engine that runs in the
 * worker, over Transformers.js. Parakeet is the default; Whisper is the other
 * model family. WebGPU is tried first and the engine falls back to WASM.
 */

import { pipeline } from "@huggingface/transformers";
import type {
  SttEngine,
  SttEngineResult,
  SttEngineTranscribeOptions,
  SttPrepareOptions,
  SttProgress,
  SttStatus,
  SttWord,
} from "../types.ts";

type Transcribe = (audio: Float32Array, options?: Record<string, unknown>) => Promise<unknown>;
type Progress = (progress: SttProgress) => void;

/** The Parakeet model the `parakeet` engine loads by default. */
export const PARAKEET_MODEL = "onnx-community/parakeet-tdt-0.6b-v3";

/** The Whisper models the `whisper` engine can be pointed at. */
export const WHISPER_MODELS = [
  { id: "onnx-community/whisper-tiny_timestamped", label: "Tiny · fastest, ~40MB" },
  { id: "onnx-community/whisper-base_timestamped", label: "Base · balanced, ~80MB" },
  { id: "onnx-community/whisper-small_timestamped", label: "Small · best, ~250MB" },
];

export const DEFAULT_WHISPER_MODEL = "onnx-community/whisper-base_timestamped";

export type TransformerEngine = "parakeet" | "whisper";

export interface TransformerEngineOptions {
  engine?: TransformerEngine;
  model?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

const wordsOf = (raw: unknown): SttWord[] => {
  if (!isRecord(raw)) return [];
  const chunks = raw["chunks"];
  if (!Array.isArray(chunks)) return [];
  const words: SttWord[] = [];
  for (const chunk of chunks) {
    if (!isRecord(chunk)) continue;
    const stamp = chunk["timestamp"];
    if (!Array.isArray(stamp)) continue;
    const start = stamp[0];
    if (typeof start !== "number") continue;
    const maybeEnd = stamp[1];
    const end = typeof maybeEnd === "number" ? maybeEnd : start;
    const text = textOf(chunk["text"]).trim();
    if (text === "") continue;
    words.push({ text, start, end, confidence: null });
  }
  return words;
};

const resultOf = (raw: unknown, backend: string | null, language: string | null): SttEngineResult => {
  const record = isRecord(raw) ? raw : {};
  const text = textOf(record["text"]).trim();
  return { text, words: wordsOf(raw), language, backend };
};

const reportDownload = (report: Progress | undefined, info: unknown): void => {
  if (report === undefined || !isRecord(info)) return;
  if (textOf(info["status"]) !== "progress") return;
  const loaded = info["loaded"];
  const total = info["total"];
  const fraction = info["progress"];
  report({
    stage: "download",
    file: textOf(info["file"]),
    loaded: typeof loaded === "number" ? loaded : undefined,
    total: typeof total === "number" ? total : undefined,
    pct: typeof fraction === "number" ? Math.round(fraction) : undefined,
  });
};

const hasWebGpu = (): boolean => typeof navigator !== "undefined" && "gpu" in navigator;

/** An engine the worker runs: `engine` names the model family, `model` overrides the default id. */
export const createTransformersEngine = (options: TransformerEngineOptions = {}): SttEngine => {
  const id: TransformerEngine = options.engine ?? "parakeet";
  const defaultModel = options.model ?? (id === "whisper" ? DEFAULT_WHISPER_MODEL : PARAKEET_MODEL);
  let state: SttStatus = "idle";
  let backend: string | null = null;
  const pipelines = new Map<string, Promise<Transcribe>>();

  const load = (model: string, device: "webgpu" | "wasm", report?: Progress): Promise<Transcribe> => {
    const dtype = device === "webgpu" ? ("fp16" as const) : ("q8" as const);
    return pipeline("automatic-speech-recognition", model, {
      device,
      dtype,
      progress_callback: (info: unknown) => reportDownload(report, info),
    }).then((value: unknown) => {
      if (typeof value !== "function") throw new Error(`stt: ${model} did not load a transcriber`);
      return value as Transcribe;
    });
  };

  const loadWithFallback = async (model: string, report?: Progress): Promise<Transcribe> => {
    if (hasWebGpu()) {
      try {
        const transcriber = await load(model, "webgpu", report);
        backend = "webgpu";
        return transcriber;
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        report?.({ stage: "retry", message: `webgpu failed, falling back to wasm: ${message}` });
      }
    }
    const transcriber = await load(model, "wasm", report);
    backend = "wasm";
    return transcriber;
  };

  const transcriberFor = (model: string, report?: Progress): Promise<Transcribe> => {
    const found = pipelines.get(model);
    if (found !== undefined) return found;
    const promise = loadWithFallback(model, report);
    pipelines.set(model, promise);
    promise.catch(() => pipelines.delete(model));
    return promise;
  };

  const queryFor = (model: string, language: string | undefined): Record<string, unknown> => {
    if (id === "whisper" || model.includes("whisper")) {
      return {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: "word",
        language: language ?? null,
        task: "transcribe",
      };
    }
    return {};
  };

  return {
    id,
    status: () => state,
    async prepare(prepareOptions: SttPrepareOptions = {}) {
      state = "loading";
      try {
        await transcriberFor(prepareOptions.model ?? defaultModel, prepareOptions.onProgress);
        state = "ready";
        return { backend };
      } catch (caught) {
        state = "error";
        throw caught;
      }
    },
    async transcribe(pcm: Float32Array, transcribeOptions: SttEngineTranscribeOptions = {}) {
      if (state !== "ready") state = "loading";
      try {
        const model = transcribeOptions.model ?? defaultModel;
        const transcriber = await transcriberFor(model, transcribeOptions.onProgress);
        transcribeOptions.onProgress?.({ stage: "transcribe", pct: 0 });
        const raw = await transcriber(pcm, queryFor(model, transcribeOptions.language));
        state = "ready";
        return resultOf(raw, backend, transcribeOptions.language ?? null);
      } catch (caught) {
        state = "error";
        throw caught;
      }
    },
  };
};
