/// <reference lib="dom" />
/**
 * @file The worker's side of a worker app in a browser: `@lightstart/app/serve`
 * with `memory` alone when no adapter types are given, on the worker's own
 * global scope. The generated `.light/worker.js` imports the browser adapter
 * types the app needs and passes them to `serveModels` with the app, the model
 * modules it imports and the project's own `defineWorker({ serve, relay,
 * mirror, opened })`; a schema never crosses the channel, and the page bundles
 * no engine store.
 */

import { MemoryAdapterType } from "../stores.ts";
import { defineWorker, serveModels as serveOn } from "../serve.ts";
import type { WorkerInput } from "../serve.ts";

export { defineWorker };
export type { WorkerContext, WorkerDefinition, WorkerInput, WorkerModels } from "../serve.ts";

/** Serve the worker's stores and model layer, and the project's own worker part, with the adapter types the entry passes (memory alone when it passes none). */
export const serveModels = (input: WorkerInput): { dispose(): void } =>
  serveOn({
    ...input,
    adapters: input.adapters ?? [new MemoryAdapterType()],
  });
