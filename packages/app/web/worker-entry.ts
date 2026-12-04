/// <reference lib="dom" />
/**
 * @file The worker's side of a worker app in a browser: `@lightstart/app/serve`
 * with the browser's adapter types, `indexeddb` (the default) and `memory`, on
 * the worker's own global scope. The generated `.light/worker.js` calls
 * `serveModels` with the app, the model modules it imports and the project's
 * own `defineWorker({ serve, relay, mirror, opened })`; a schema never crosses
 * the channel, and the page bundles no engine store.
 */

import { MemoryAdapterType } from "../stores.ts";
import { defineWorker, serveModels as serveOn } from "../serve.ts";
import type { WorkerInput } from "../serve.ts";
import { IndexedDBAdapterType } from "./indexeddb.ts";

export { defineWorker };
export type { WorkerContext, WorkerDefinition, WorkerInput, WorkerModels } from "../serve.ts";

/** Serve the worker's stores and model layer, and the project's own worker part, with the browser's adapter types. */
export const serveModels = (input: WorkerInput): { dispose(): void } =>
  serveOn({
    ...input,
    adapters: input.adapters ?? [new IndexedDBAdapterType(), new MemoryAdapterType()],
    defaultAdapter: input.defaultAdapter ?? "indexeddb",
  });
