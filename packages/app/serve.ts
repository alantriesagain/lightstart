/**
 * @file `@lightstart/app/serve`: a worker app's model layer, served from
 * whatever runs it: a web worker (`web/worker-entry.ts` wraps it with the
 * browser's adapter types), or a node or scriptc process that keeps the stores
 * for a page and reaches it over its own `Port` (a desktop backend over its
 * bridge). `serveModels({ app, models, worker, port, adapters })` plans and
 * opens every declared store with the adapter types it is given, builds the
 * engine store, and serves the model apis plus the `Store` calls the run needs
 * (`count`, `addMany`, `close`) over `@lightstart/rpc`. `modelChanged` and
 * the model diagnostics are relayed to the page. A project's own
 * `defineWorker({ serve, relay, mirror, opened })` is served beside light's on
 * the same port. Nothing here touches a browser or node API.
 */

import { client, mirror, portOf, relay, serve } from "@lightstart/rpc";
import type { Handler, MirrorSignal, Mirrored, Port } from "@lightstart/rpc";
import { createModelHandlers, createStore, storeRequest } from "@lightstart/light/model/store";
import { configureModel } from "@lightstart/light/model";
import { idbError, idbLog, idbWarn, modelChanged, modelError, modelWarn } from "@lightstart/light/model/events";
import { event } from "@lightstart/light/signals";
import type { Emitter } from "@lightstart/light/signals";
import type { ModelApi, ModelCommand, ModelSchema, QueryOptions, Row, StorageAdapter, Store, WhereClause, WriteOptions } from "@lightstart/light/model/types.ts";
import type { App } from "./index.ts";
import type { AppManifest } from "./manifest.ts";
import { MemoryAdapterType, plan, schemasOf } from "./stores.ts";
import type { AdapterType, StoreHost } from "./stores.ts";

/** What the worker opens models from: each model's api, whose `schema` is all the store needs. */
export type WorkerModels = Record<string, { readonly schema?: ModelSchema }>;

/** What `opened` reaches: the app, the worker's engine store, and a request to a handler the page serves. */
export interface WorkerContext {
  app: App;
  store: Store;
  request(name: string, payload?: unknown): Promise<unknown>;
  /** Serve more requests from now on, beside light's (a name light uses is an error; a project name served before is replaced). */
  serve(handlers: Record<string, (payload: unknown) => unknown>): void;
}

/** A worker app's own part of the worker: requests, events, mirrored signals and the work its stores opening calls for. */
export interface WorkerDefinition {
  /** Request handlers served beside light's; a name light uses is an error. */
  serve?: Record<string, (payload: unknown) => unknown>;
  /** Events relayed beside light's; a name light relays is an error. */
  relay?: Record<string, Emitter<unknown>>;
  /** Signals mirrored to or from the page, each with the side that owns it. */
  mirror?: Record<string, { signal: MirrorSignal<unknown>; owner: boolean }>;
  /** Runs once the stores are open and before the page's `open` answers; an error here rejects `open`. */
  opened?: (context: WorkerContext) => Promise<void> | void;
}

/** Name a project's worker part: `defineWorker` answers its definition, typed. */
export const defineWorker = (definition: WorkerDefinition): WorkerDefinition => definition;

/** What `serveModels` takes: the app, the model modules, the project's own worker part, the port, and the adapter types the stores open with. */
export interface WorkerInput {
  app: App;
  models: WorkerModels;
  worker?: WorkerDefinition;
  /** Where to serve; the running global scope (a web worker's) when absent. */
  port?: Port;
  /** The adapter types the stores open with, beside the project's registered ones; `memory` alone when absent. */
  adapters?: readonly AdapterType[];
  /** The adapter type of a store that names none; the first of `adapters` when absent. */
  defaultAdapter?: string;
  /**
   * A store the process opened itself (`openServedStore`) and keeps: `open` answers at once (the
   * project's `opened` runs on the first), and `store.close` leaves it open. A backend whose own
   * work writes the models before any page connects, and outlives a page's reload, serves this way.
   */
  store?: Store;
}

/** What `openServedStore` takes: the app, its model modules, and the adapter types its stores open with. */
export interface ServedStoreInput {
  app: App;
  models: WorkerModels;
  adapters?: readonly AdapterType[];
  defaultAdapter?: string;
  /** Open every store in memory instead. */
  memoryOnly?: boolean;
}

/** An emitter that repeats what `source` emits, as `unknown`: the side that serves only sends these, so one way is enough. */
const forwarded = <T>(source: Emitter<T>): Emitter<unknown> => {
  const out = event<unknown>();
  source.on((value: T) => out.emit(value));
  return out;
};

/** The events served to the page: every write, then the diagnostics, by the names the page relays them under. */
const relayedEvents = (): Record<string, Emitter<unknown>> => {
  const events: Record<string, Emitter<unknown>> = {};
  events["modelChanged"] = forwarded(modelChanged);
  events["modelError"] = forwarded(modelError);
  events["modelWarn"] = forwarded(modelWarn);
  events["idbError"] = forwarded(idbError);
  events["idbLog"] = forwarded(idbLog);
  events["idbWarn"] = forwarded(idbWarn);
  return events;
};

const LIGHT_REQUESTS: readonly string[] = ["open", "model", "store.count", "store.addMany", "store.close"];

/** How long one request from the worker to a page handler may take before it rejects. */
const REQUEST_TIMEOUT = 30_000;

const refuseClash = (names: readonly string[], taken: readonly string[], what: string): void => {
  for (const name of names) {
    if (taken.includes(name)) throw new Error(`The worker's ${what} names "${name}", which light's worker already uses`);
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const recordOf = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error("the worker got a request with no payload");
  return value;
};

const textOf = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key];
  if (typeof value !== "string") throw new Error(`the worker got a request without "${key}"`);
  return value;
};

/** A `MODEL:*` command from a request's payload: the model, and each field the payload carries with its kind. */
const commandOf = (model: string, data: Record<string, unknown>): ModelCommand => {
  const command: ModelCommand = { model };
  const id = data["id"];
  if (typeof id === "string" || typeof id === "number") command.id = id;
  if (data["opts"] !== undefined) command.opts = data["opts"];
  const where = data["where"];
  if (isRecord(where)) command.where = where as WhereClause;
  const fields = data["fields"];
  if (Array.isArray(fields)) command.fields = fields.filter((field): field is string => typeof field === "string");
  const row = data["row"];
  if (isRecord(row)) command.row = row as Row;
  const rows = data["rows"];
  if (Array.isArray(rows)) command.rows = rows.filter(isRecord) as Row[];
  const patch = data["patch"];
  if (isRecord(patch)) command.patch = patch as Row;
  return command;
};

/** The host the stores open on: the adapter types given (else `memory`), and every project adapter type registered here. */
const hostOf = (input: ServedStoreInput | WorkerInput): StoreHost => {
  const adapters: readonly AdapterType[] = input.adapters !== undefined && input.adapters.length > 0 ? input.adapters : [new MemoryAdapterType()];
  const first = adapters[0];
  return { name: "worker", adapters, defaultAdapter: input.defaultAdapter ?? (first !== undefined ? first.name : "memory") };
};

/** The model modules as the manifest lists them. */
const listed = (models: WorkerModels): { name: string; model: ModelApi<Row, ModelSchema> }[] => {
  const out: { name: string; model: ModelApi<Row, ModelSchema> }[] = [];
  for (const name of Object.keys(models)) out.push({ name, model: models[name] as ModelApi<Row, ModelSchema> });
  return out;
};

/**
 * Plan and open every store the app declares with the given adapter types, build the engine store
 * over them, and make it what every model call in this process goes through. A backend opens its
 * stores this way at its start and hands them to `serveModels({ store })`.
 */
export const openServedStore = async (input: ServedStoreInput): Promise<Store> => {
  const app = input.app;
  const manifest: AppManifest = { app, models: listed(input.models), controllers: [], routes: null, views: [] };
  const schemas = schemasOf(manifest);
  const databases: Record<string, StorageAdapter> = {};
  for (const planned of plan(manifest, hostOf(input), input.memoryOnly === true)) {
    databases[planned.store] = await planned.type.open(app, planned.store, planned.at, schemas, planned.store === "main");
  }
  const made = createStore({ models: schemas, databases, defaultAdapter: "main" });
  configureModel({ request: storeRequest(made) });
  return made;
};

/** Serve the worker's stores and model layer, and the project's own worker part, on this worker's port. */
export const serveModels = (input: WorkerInput): { dispose(): void } => {
  const worker = input.worker ?? {};
  const ownServe = worker.serve ?? {};
  const ownRelay = worker.relay ?? {};
  const events = relayedEvents();
  refuseClash(Object.keys(ownServe), LIGHT_REQUESTS, "serve table");
  const addHandlers = (handlers: Record<string, (payload: unknown) => unknown>): void => {
    refuseClash(Object.keys(handlers), LIGHT_REQUESTS, "serve table");
    for (const name of Object.keys(handlers)) {
      const handler = handlers[name];
      if (handler !== undefined) table[name] = handler;
    }
  };
  refuseClash(Object.keys(ownRelay), Object.keys(events), "relay table");
  const port = input.port ?? portOf(globalThis);
  const workerClient = client(port, { timeoutMs: REQUEST_TIMEOUT, idPrefix: "worker:" });

  const kept = input.store ?? null;
  let store: Store | null = kept;
  let openedRan = false;
  const openStore = (): Store => {
    if (store === null) throw new Error("the worker's stores are not open");
    return store;
  };
  const handlers = createModelHandlers(openStore);

  const open = async (value: unknown): Promise<void> => {
    const payload = recordOf(value);
    const app = input.app;
    if (kept !== null) {
      if (openedRan || worker.opened === undefined) return;
      openedRan = true;
      await worker.opened({ app, store: kept, request: (name, requestPayload) => workerClient.request(name, requestPayload), serve: addHandlers });
      return;
    }
    const made = await openServedStore({ app, models: input.models, adapters: input.adapters, defaultAdapter: input.defaultAdapter, memoryOnly: payload["memoryOnly"] === true });
    store = made;
    if (worker.opened !== undefined) {
      try {
        await worker.opened({ app, store: made, request: (name, requestPayload) => workerClient.request(name, requestPayload), serve: addHandlers });
      } catch (error) {
        store = null;
        await made.close();
        throw error;
      }
    }
  };

  const lightServe: Record<string, Handler> = {
    open: (value) => open(value),
    model: (value) => {
      const payload = recordOf(value);
      const action = textOf(payload, "action");
      const model = textOf(payload, "model");
      const data = isRecord(payload["payload"]) ? payload["payload"] : {};
      const handler = handlers[action];
      if (handler === undefined) throw new Error(`the worker has no model action "${action}"`);
      return handler(commandOf(model, data));
    },
    "store.count": (value) => {
      const payload = recordOf(value);
      const opts = isRecord(payload["opts"]) ? (payload["opts"] as QueryOptions) : undefined;
      return openStore().count(textOf(payload, "model"), opts);
    },
    "store.addMany": (value) => {
      const payload = recordOf(value);
      const rows = Array.isArray(payload["rows"]) ? payload["rows"].filter(isRecord) : [];
      const opts = isRecord(payload["opts"]) ? (payload["opts"] as WriteOptions) : undefined;
      return openStore().addMany(textOf(payload, "model"), rows as Row[], opts);
    },
    "store.close": () => {
      if (kept !== null) return undefined;
      const closing = store;
      store = null;
      return closing === null ? undefined : closing.close();
    },
  };
  const table: Record<string, Handler> = {};
  for (const name of Object.keys(lightServe)) {
    const handler = lightServe[name];
    if (handler !== undefined) table[name] = handler;
  }
  for (const name of Object.keys(ownServe)) {
    const handler = ownServe[name];
    if (handler !== undefined) table[name] = handler;
  }
  for (const name of Object.keys(ownRelay)) {
    const emitter = ownRelay[name];
    if (emitter !== undefined) events[name] = emitter;
  }
  const served = serve(port, table);
  const relayed = relay(port, events);
  const mirrors = worker.mirror ?? {};
  const mirrored: Mirrored[] = [];
  for (const name of Object.keys(mirrors)) {
    const entry = mirrors[name];
    if (entry !== undefined) mirrored.push(mirror(port, name, entry.signal, { owner: entry.owner }));
  }
  return {
    dispose(): void {
      for (const installed of mirrored) installed.dispose();
      relayed.dispose();
      served.dispose();
      workerClient.close();
    },
  };
};
