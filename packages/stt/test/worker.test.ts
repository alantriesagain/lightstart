// node-only
/**
 * @file The worker handlers over a real message channel: progress crosses
 * before the answer, the PCM buffer moves, and a fake engine stands behind
 * the same `prepare` and `transcribe` names the worker serves.
 */

import { MessageChannel } from "node:worker_threads";
import { client, portOf, serve } from "@lightstart/rpc";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { createSttHandlers } from "../worker/handlers.ts";
import type { SttEngine, SttProgress, SttStatus } from "../types.ts";

const fake = (): SttEngine => {
  let state: SttStatus = "idle";
  return {
    id: "fake",
    status: () => state,
    async prepare({ onProgress } = {}) {
      onProgress?.({ stage: "download", pct: 25 });
      state = "ready";
      return { backend: "wasm" };
    },
    async transcribe(pcm, { onProgress } = {}) {
      onProgress?.({ stage: "transcribe", pct: 0 });
      return {
        text: "hello",
        words: [{ text: "hello", start: 0, end: pcm.length / 16000, confidence: null }],
        backend: "wasm",
      };
    },
  };
};

const channel = new MessageChannel();
const server = serve(portOf(channel.port2), createSttHandlers(fake()));
const rpc = client(portOf(channel.port1), { timeoutMs: 1000 });

const prepareProgress: SttProgress[] = [];
const prepared = await rpc.request("prepare", {}, { onProgress: (value) => prepareProgress.push(value as SttProgress) });
ok("prepare answers an object", typeof prepared === "object" && prepared !== null);
eq(
  "prepare reports its progress first",
  prepareProgress[0]?.stage ?? "",
  "download",
);

const pcm = new Float32Array(16000);
const buffer = pcm.buffer;
const transcribeProgress: SttProgress[] = [];
const answer = await rpc.request(
  "transcribe",
  { pcm, language: "en" },
  {
    transfer: [buffer],
    onProgress: (value) => transcribeProgress.push(value as SttProgress),
  },
);
const record = typeof answer === "object" && answer !== null ? (answer as Record<string, unknown>) : {};
eq("the answer keeps the text", String(record["text"] ?? ""), "hello");
eq("the answer keeps the backend", String(record["backend"] ?? ""), "wasm");
eqn("the buffer moved to the worker", buffer.byteLength, 0);
eq(
  "transcribe reports its progress first",
  transcribeProgress[0]?.stage ?? "",
  "transcribe",
);

rpc.close();
server.dispose();
channel.port1.close();
channel.port2.close();
done();
