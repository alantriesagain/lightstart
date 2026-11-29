/**
 * @lightstart/stt/worker/handlers: the worker's side of the channel, over an
 * engine it is given. `serve` needs nothing more from this module, so a test
 * can put a fake engine behind the same handlers.
 */

import type { Handler } from "@lightstart/rpc";
import type { SttEngine, SttPreparePayload, SttTranscribePayload } from "../types.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringField = (record: Record<string, unknown>, name: string): string | undefined => {
  const value = record[name];
  return typeof value === "string" ? value : undefined;
};

const readPrepare = (value: unknown): SttPreparePayload => {
  if (!isRecord(value)) return {};
  return { model: stringField(value, "model") };
};

const readTranscribe = (value: unknown): SttTranscribePayload => {
  if (!isRecord(value)) throw new Error("stt: transcribe needs an object payload");
  const pcm = value["pcm"];
  if (!(pcm instanceof Float32Array)) throw new Error("stt: transcribe needs a Float32Array pcm");
  return { pcm, language: stringField(value, "language"), model: stringField(value, "model") };
};

/** The worker handlers over `engine`: `prepare` and `transcribe`, with progress before each answer. */
export const createSttHandlers = (engine: SttEngine): Record<string, Handler> => ({
  prepare: (payload, { progress }) => {
    const input = readPrepare(payload);
    return engine.prepare({
      model: input.model,
      onProgress: (report) => progress(report),
    });
  },
  transcribe: (payload, { progress }) => {
    const input = readTranscribe(payload);
    return engine.transcribe(input.pcm, {
      language: input.language,
      model: input.model,
      onProgress: (report) => progress(report),
    });
  },
});
