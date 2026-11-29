/**
 * @file A self-hosted backend over one SQLite file. `createBackend` opens the
 * driver, registers the light SQL adapter, applies the model schemas, builds
 * the generated and declared views and procedures, opens sign-in, and answers
 * the `@lightstart/server` app that serves them. The same object exposes the
 * synchronous `runView` and `runProcedure` the HTTP routes use.
 */

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { App, HttpError } from "@lightstart/server";
import { createAdapter, registerStorageAdapter } from "@lightstart/light/model/adapter";
import SqlAdapter, { SqlWriter } from "@lightstart/light/model/sql";
import { createStore } from "@lightstart/light/model/store";

import { backendApp } from "./app.ts";
import { openAuth } from "./auth.ts";
import { backendPolicy } from "../engine/policy.ts";
import { LiveHub } from "../engine/live.ts";
import { openBroadcast } from "../engine/broadcast.ts";
import { openStamps } from "../engine/stamps.ts";
import { ProcedureQueue, executeProcedure, executeProcedureAsync, makeProcedures, defineProcedure } from "../engine/procedures.ts";
import { defineView, makeViews, runView } from "../engine/views.ts";
import { lightModels as lightModelsOf } from "../engine/light-schema.ts";

import type { Backend, CreateOptions, Procedure, ProcedureSpec, Schema, ViewDefinition, ViewSpec } from "../index.ts";

let registered = false;
if (!registered) {
  registerStorageAdapter("sql", SqlAdapter);
  registered = true;
}

const schemaMap = (models: Array<{ name: string; schema: Schema }> | Record<string, Schema>): Record<string, Schema> => {
  if (Array.isArray(models)) return Object.fromEntries(models.map((model) => [model.name, model.schema]));
  return models ?? {};
};

const normalizeViews = (views: ViewSpec[]): ViewDefinition[] =>
  views.map((view) => ("generated" in view && view.generated !== undefined ? (view as ViewDefinition) : defineView(view)));

const normalizeProcedures = (procedures: ProcedureSpec[]): Procedure[] =>
  procedures.map((procedure) => ("generated" in procedure && procedure.generated !== undefined ? (procedure as Procedure) : defineProcedure(procedure)));

const searchOf = (params: Record<string, unknown> | undefined): URLSearchParams => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) search.set(key, String(value));
  return search;
};

/**
 * Open a backend. `db` is an already open driver or `dbPath` a file to open;
 * `models` is the schema record; `views` and `procedures` are declared specs
 * that replace the generated ones by name. `driver` is the class whose
 * `open(path)` makes the database (`@lightstart/sqlite/node` or `/native`).
 * Sign-in is `@lightstart/auth`: `mailer` sends its codes and `env` is the
 * environment its routes read.
 */
export const createBackend = async (options: CreateOptions = {}): Promise<Backend> => {
  const { db = null, dbPath = null, driver = null, models = {}, views = [], procedures = [], policies = {}, env = {}, live = true, groupCommit = true, closeDb = true, mailer = null, policy = null } = options;
  const resolvedPolicy = policy ?? backendPolicy(policies);
  let database = db;
  if (database === null) {
    if (dbPath === null) throw new Error("createBackend needs db or dbPath");
    if (driver === null) throw new Error("createBackend needs a driver (Database.open) with dbPath");
    if (dbPath !== ":memory:") mkdirSync(dirname(resolve(dbPath)), { recursive: true });
    database = driver.open(dbPath);
  }
  const schemas = schemaMap(models);
  const modelMap = lightModelsOf(schemas as unknown as Record<string, Record<string, unknown>>) as unknown as Record<string, Schema>;
  for (const [name, schema] of Object.entries(schemas))
    if (typeof schema?.$serverPolicy === "string" && policies[schema.$serverPolicy] === undefined) throw new Error(`model "${name}" declares $serverPolicy "${schema.$serverPolicy}", which is not in the policies option`);

  const adapter = createAdapter("sql", { name: "backend", db: database, models: modelMap });
  await adapter.init();
  const databases: Record<string, ReturnType<typeof createAdapter>> = { sql: adapter };
  for (const schema of Object.values(schemas)) if (typeof schema?.$store === "string") databases[schema.$store] = adapter;
  const store = createStore({ models: modelMap, databases, defaultAdapter: "sql" });
  const writer = new SqlWriter({ db: database, models: modelMap, store });
  const stamps = openStamps(database);
  const backend: Backend = {
    db: database,
    store,
    writer,
    models: schemas,
    policies,
    env,
    auth: null,
    logger: null,
    policy: resolvedPolicy,
    views: makeViews(schemas, normalizeViews(views), resolvedPolicy),
    procedures: makeProcedures(schemas, normalizeProcedures(procedures), resolvedPolicy),
    live: null,
    app: new App(),
    queue: null,
    pendingWrites: new Set(),
    stamps,
    broadcast: null,
    get epoch() {
      return stamps.epoch;
    },
    get version() {
      return stamps.version();
    },
    stamp(reads = []) {
      return stamps.stamp(reads);
    },
    runView(name, params = {}, user = null) {
      const view = backend.views.get(name);
      if (view === undefined) throw new HttpError(404, `no view "${name}"`);
      return runView(backend.db, view, searchOf(params), user);
    },
    runProcedure(name, input = {}, user = null) {
      const result = executeProcedure(backend, name, input, user);
      backend.live?.schedule();
      return result;
    },
    async runProcedureAsync(name, input = {}, user = null) {
      const result = await executeProcedureAsync(backend, name, input, user);
      backend.live?.schedule();
      return result;
    },
    async close() {
      backend.broadcast?.close();
      if (closeDb) await store.close();
    },
  };
  openAuth(backend, { mailer });
  backend.queue = groupCommit ? new ProcedureQueue(backend) : null;
  if (live) backend.live = new LiveHub(backend);
  backend.broadcast = openBroadcast(database, (written) => void backend.live?.notifyChanged(written));
  backend.app = backendApp(backend);
  backend.logger = backend.app.logger;
  return backend;
};

export { backendApp } from "./app.ts";
export { defineProcedure } from "../engine/procedures.ts";
export { defineView } from "../engine/views.ts";
export { executeProcedure, executeProcedureAsync } from "../engine/procedures.ts";
export { runView } from "../engine/views.ts";
export { backendPolicy } from "../engine/policy.ts";
export type { Backend, CreateOptions, ModelApi, Procedure, ProcedureSpec, Row, Schema, Transaction, User, ViewDefinition, ViewSpec } from "../index.ts";
export default { createBackend, defineProcedure, defineView };
