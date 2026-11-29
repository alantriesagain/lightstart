/**
 * @lightstart/stt/worker-engine: the page side of the speech worker, an
 * `SttEngine` that sends `prepare` and `transcribe` over `@lightstart/rpc`
 * and turns the worker's progress frames into the engine's progress reports.
 */

import { client } from "@lightstart/rpc";
import type { RpcClient } from "@lightstart/rpc";
import type {
  SttEngine,
  SttEngineResult,
  SttEngineTranscribeOptions,
  SttPrepareOptions,
  SttPrepared,
  SttProgress,
  SttStatus,
} from "./types.ts";

export interface WorkerEngineOptions {
  id?: string;
  spawn?: () => Worker;
}

const defaultSpawn = (): Worker => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });

const asPrepared = (value: unknown): SttPrepared => {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const backend = record["backend"];
  return { backend: typeof backend === "string" ? backend : null };
};

const asResult = (value: unknown): SttEngineResult => {
  if (typeof value !== "object" || value === null) throw new Error("stt: the worker answered no result");
  return value as SttEngineResult;
};

const asProgress = (value: unknown): SttProgress =>
  typeof value === "object" && value !== null ? (value as SttProgress) : { stage: "transcribe" };

/** An engine whose worker is spawned once, on the first `prepare` or `transcribe`. */
export const createWorkerEngine = (options: WorkerEngineOptions = {}): SttEngine => {
  const id = options.id ?? "parakeet";
  const spawn = options.spawn ?? defaultSpawn;
  let rpc: RpcClient | null = null;
  let state: SttStatus = "idle";
  let backend: string | null = null;

  const connection = (): RpcClient => {
    if (typeof Worker === "undefined") throw new Error("stt: this runtime has no Worker");
    if (rpc === null) rpc = client(spawn(), { timeoutMs: 0, idPrefix: `${id}:` });
    return rpc;
  };

  return {
    id,
    status: () => (typeof Worker === "undefined" ? "unavailable" : state),
    async prepare(prepareOptions: SttPrepareOptions = {}) {
      if (state === "ready") return { backend };
      state = "loading";
      try {
        const answer = await connection().request(
          "prepare",
          { model: prepareOptions.model },
          { onProgress: (progress) => prepareOptions.onProgress?.(asProgress(progress)) },
        );
        const prepared = asPrepared(answer);
        backend = prepared.backend ?? null;
        state = "ready";
        return prepared;
      } catch (caught) {
        state = "error";
        throw caught;
      }
    },
    async transcribe(pcm: Float32Array, transcribeOptions: SttEngineTranscribeOptions = {}) {
      if (state !== "ready") state = "loading";
      try {
        const answer = await connection().request(
          "transcribe",
          { pcm, language: transcribeOptions.language, model: transcribeOptions.model },
          {
            transfer: [pcm.buffer],
            onProgress: (progress) => transcribeOptions.onProgress?.(asProgress(progress)),
          },
        );
        const result = asResult(answer);
        backend = result.backend ?? backend;
        state = "ready";
        return result;
      } catch (caught) {
        state = "error";
        throw caught;
      }
    },
  };
};
