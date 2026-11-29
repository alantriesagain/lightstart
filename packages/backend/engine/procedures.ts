/**
 * @file Procedures are named synchronous functions inside one write
 * transaction: `run(tx, input, auth)`, where `tx.sql` is a tagged statement,
 * `tx.models[model]` is the schema-aware write api, and `tx.after(fn)` defers a
 * side effect until the commit. Every model gets `add`, `edit` and `remove`
 * procedures gated by its permissions; a declared procedure replaces them by
 * name.
 */

import { HttpError } from "@lightstart/server";
import { ValidationError } from "@lightstart/light/model";
import { arrayFieldsOf, decodeRow } from "@lightstart/light/model/sql";
import { buildCountSQL, buildSelectSQL } from "@lightstart/light/model/sql-builder";
import type { ModelSchema, QueryOptions, WhereClause } from "@lightstart/light/model";
import type { SqlStatement } from "@lightstart/sqlite";

import { validateFields } from "./input.ts";
import { bumpStamp, bumpVersion } from "./stamps.ts";

import type { Backend, ModelApi, PermissionDecision, Policy, Prepared, Procedure, ProcedureSpec, Row, Schema, ServerPolicy, Transaction, User } from "../index.ts";

const permission = (policy: Policy, schema: Schema, model: string, operation: string, user: User | null, row: Row | null = null): PermissionDecision => {
  const decision = policy.check(schema, operation, user, row);
  if (!decision.allowed) throw new HttpError(user === null ? 401 : 403, `${operation} "${model}" is not permitted`);
  return decision;
};

const storedOf = (backend: Backend, model: string, id: string | number): Row | null => backend.writer.get(model, id);

const written = <T>(write: () => T): T => {
  try {
    return write();
  } catch (error) {
    if (error instanceof ValidationError) throw new HttpError(400, Object.values(error.errors).join("; "));
    throw error;
  }
};

const modelApi = (backend: Backend, model: string, user: User | null, after: Array<() => void>, touched: Set<string>): ModelApi => {
  const db = backend.db;
  const schema = backend.models[model];
  if (!schema) throw new HttpError(500, `no model "${model}"`);
  const defer = (work: () => void): void => {
    after.push(work);
  };

  const api: ModelApi = {
    add(data) {
      permission(backend.policy, schema, model, "create", user);
      touched.add(model);
      return written(() => backend.writer.add(model, data, { user, defer, shape: (row) => backend.policy.stampOwner(schema, row, user) }));
    },

    addMany(rows) {
      return rows.map((row) => api.add(row));
    },

    edit(id, patch) {
      const current = storedOf(backend, model, id);
      if (current === null) throw new HttpError(404, `${model} "${String(id)}" not found`);
      permission(backend.policy, schema, model, "write", user, current);
      touched.add(model);
      return written(() => backend.writer.edit(model, id, patch, { user, defer, shape: (changes) => backend.policy.lockOwner(schema, changes, user), current }));
    },

    remove(id) {
      const current = storedOf(backend, model, id);
      if (current === null) return false;
      permission(backend.policy, schema, model, "delete", user, current);
      touched.add(model);
      return backend.writer.remove(model, id, { user, defer, current });
    },

    get(id) {
      const row = storedOf(backend, model, id);
      if (row === null) return null;
      permission(backend.policy, schema, model, "read", user, row);
      return row;
    },

    query(options: QueryOptions<Row> = {}) {
      const decision = permission(backend.policy, schema, model, "read", user);
      const where = { ...(options.where ?? {}) } as Record<string, unknown>;
      if (decision.filterByOwner && decision.ownerField !== undefined) where[decision.ownerField] = (user as User).id;
      const query = buildSelectSQL(model, { ...options, where: where as WhereClause, arrays: arrayFieldsOf(schema as ModelSchema) });
      return db.prepare(query.sql).all(query.params).map((row) => decodeRow(schema as ModelSchema, row));
    },

    count(where: WhereClause = {}) {
      const decision = permission(backend.policy, schema, model, "read", user);
      const scoped = { ...where } as Record<string, unknown>;
      if (decision.filterByOwner && decision.ownerField !== undefined) scoped[decision.ownerField] = (user as User).id;
      const query = buildCountSQL(model, { where: scoped as WhereClause, arrays: arrayFieldsOf(schema as ModelSchema) });
      return Number(db.prepare(query.sql).get(query.params)?.["count"] ?? 0);
    },
  };
  return api;
};

/** A write through raw SQL may touch any model: live views and ETags treat it as touching all of them. */
export const ANY_MODEL = "*";

const READ_ONLY = /^\s*(select|values|pragma|explain)\b/i;

/**
 * Build the transaction a procedure body receives. `touched` collects the
 * models it writes: each `tx.models` write names its model, and raw SQL that
 * changes rows names every model.
 */
export const makeTransaction = (backend: Backend, user: User | null, after: Array<() => void>, touched: Set<string> = new Set()): Transaction => {
  const db = backend.db;
  const models = backend.models;
  const write = (statement: SqlStatement, values: unknown[]): unknown => {
    const result = statement.run(values);
    if (result.changes > 0) touched.add(ANY_MODEL);
    return result;
  };
  const tx: Transaction = {
    sql(strings, ...values) {
      let text = "";
      for (let index = 0; index < strings.length; index++) text += strings[index] + (index < values.length ? "?" : "");
      const statement = db.prepare(text);
      if (statement.columns === 0) return write(statement, values);
      if (!READ_ONLY.test(text)) touched.add(ANY_MODEL);
      return statement.all(values);
    },
    query(text, values = []) {
      if (!READ_ONLY.test(text)) touched.add(ANY_MODEL);
      return db.prepare(text).all(values);
    },
    run(text, values = []) {
      return write(db.prepare(text), values);
    },
    after(fn) {
      after.push(fn);
    },
    models: {},
    user,
  };
  for (const model of Object.keys(models)) {
    if (model.startsWith("$")) continue;
    tx.models[model] = modelApi(backend, model, user, after, touched);
  }
  return tx;
};

/** A procedure's author-facing definition. */
export const defineProcedure = (spec: ProcedureSpec): Procedure => {
  if (typeof spec?.name !== "string" || spec.name === "") throw new TypeError("a procedure needs a name");
  if (typeof spec.run !== "function") throw new TypeError(`procedure "${spec.name}" needs a run function`);
  return {
    name: spec.name,
    input: spec.input ?? null,
    auth: spec.auth ?? "user",
    writes: Array.isArray(spec.writes) ? spec.writes : [],
    model: spec.model ?? null,
    operation: spec.operation ?? null,
    run: spec.run,
    generated: false,
  };
};

/** The default writes every model gets: add, edit and remove, under its permissions. */
export const defaultProcedures = (models: Record<string, Schema>, policy: Policy): Map<string, Procedure> => {
  const procedures = new Map<string, Procedure>();
  for (const [model, schema] of Object.entries(models)) {
    if (model.startsWith("$")) continue;
    const createLevel = policy.level(schema, "create");
    const writeLevel = policy.level(schema, "write");
    const deleteLevel = policy.level(schema, "delete");
    if (createLevel !== "none")
      procedures.set(`${model}.add`, {
        name: `${model}.add`,
        input: null,
        auth: createLevel === "public" ? "public" : "user",
        writes: [model],
        model,
        operation: "add",
        run: (tx, input) => tx.models[model].add(input),
        generated: true,
      });
    if (writeLevel !== "none")
      procedures.set(`${model}.edit`, {
        name: `${model}.edit`,
        input: null,
        auth: writeLevel === "public" ? "public" : "user",
        writes: [model],
        model,
        operation: "edit",
        run: (tx, input) => tx.models[model].edit(input.id as string | number, (input.patch ?? input) as Row),
        generated: true,
      });
    if (deleteLevel !== "none")
      procedures.set(`${model}.remove`, {
        name: `${model}.remove`,
        input: null,
        auth: deleteLevel === "public" ? "public" : "user",
        writes: [model],
        model,
        operation: "remove",
        run: (tx, input) => tx.models[model].remove(input.id as string | number),
        generated: true,
      });
  }
  return procedures;
};

/** The procedures a backend serves: the generated ones, with the declared ones over them. */
export const makeProcedures = (models: Record<string, Schema>, declared: Procedure[], policy: Policy): Map<string, Procedure> => {
  const procedures = defaultProcedures(models, policy);
  for (const procedure of declared) procedures.set(procedure.name, procedure);
  return procedures;
};

const prepare = (backend: Backend, name: string, input: Row | null | undefined, user: User | null): Prepared => {
  const procedure = backend.procedures.get(name);
  if (!procedure) throw new HttpError(404, `no procedure "${name}"`);
  if (procedure.auth === "user" && user === null) throw new HttpError(401, `procedure "${name}" needs a session`);
  if (procedure.auth === "admin" && user?.admin !== true) throw new HttpError(403, `procedure "${name}" needs an admin`);
  const payload = input ?? {};
  if (procedure.input !== null)
    try {
      validateFields(procedure.input, payload, "add");
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : String(error));
    }

  return { procedure, payload, user };
};

const runPrepared = (backend: Backend, prepared: Prepared, after: Array<() => void>, touched: Set<string>, commit = true): unknown => {
  const { procedure, payload, user } = prepared;
  for (const model of procedure.writes) touched.add(model);
  let result: unknown;
  backend.db.transaction(() => {
    result = procedure.run(makeTransaction(backend, user, after, touched), payload, user);
    const maybeThenable = result as { then?: unknown };
    if (result !== null && typeof result === "object" && typeof maybeThenable.then === "function") throw new HttpError(500, `procedure "${procedure.name}" must be synchronous`);
    if (commit) noteWrites(backend, [touched]);
  });
  return result;
};

const runAfter = (backend: Backend, after: Array<() => void>): void => {
  for (const work of after)
    try {
      work();
    } catch (error) {
      backend.logger?.error("after commit", error);
    }
};

const bump = (backend: Backend, model: string): void => {
  bumpStamp(backend.db, model);
  backend.pendingWrites.add(model);
};

const noteWrites = (backend: Backend, touches: Set<string>[]): void => {
  for (const touched of touches) {
    if (touched.size === 0) continue;
    if (touched.has(ANY_MODEL)) {
      for (const model of Object.keys(backend.models)) bump(backend, model);
      backend.pendingWrites.add(ANY_MODEL);
    } else for (const model of touched) bump(backend, model);
    bumpVersion(backend.db);
  }
  backend.stamps.mark();
};

const broadcastWrites = (backend: Backend, touches: Set<string>[]): void => {
  if (backend.broadcast === null) return;
  const models = new Set<string>();
  for (const touched of touches)
    if (touched.has(ANY_MODEL)) models.add(ANY_MODEL);
    else for (const model of touched) models.add(model);

  backend.broadcast.post(models);
};

/** Procedures waiting in the same tick, run in one transaction, each under its own savepoint. */
export class ProcedureQueue {
  readonly backend: Backend;
  pending: Array<{ prepared: Prepared; resolve: (value: unknown) => void; reject: (reason: unknown) => void }>;
  scheduled: boolean;

  constructor(backend: Backend) {
    this.backend = backend;
    this.pending = [];
    this.scheduled = false;
  }

  run(name: string, input: Row | null | undefined, user: User | null): Promise<unknown> {
    let prepared: Prepared;
    try {
      prepared = prepare(this.backend, name, input, user);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.enqueue(prepared);
  }

  enqueue(prepared: Prepared): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.pending.push({ prepared, resolve, reject });
      this.schedule();
    });
  }

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => this.flush());
  }

  flush(): void {
    const jobs = this.pending;
    this.pending = [];
    this.scheduled = false;
    if (jobs.length === 0) return;
    const outcomes: Array<{ result?: unknown; error?: unknown }> = new Array(jobs.length);
    const afters: Array<Array<() => void>> = new Array(jobs.length);
    const written: Set<string>[] = [];
    try {
      this.backend.db.transaction(() => {
        for (let index = 0; index < jobs.length; index++) {
          const after: Array<() => void> = [];
          const touched = new Set<string>();
          afters[index] = after;
          try {
            outcomes[index] = { result: runPrepared(this.backend, jobs[index].prepared, after, touched, false) };
            written.push(touched);
          } catch (error) {
            outcomes[index] = { error };
          }
        }
        noteWrites(this.backend, written);
      });
    } catch (error) {
      for (const job of jobs) job.reject(error);
      return;
    }
    broadcastWrites(this.backend, written);
    for (let index = 0; index < jobs.length; index++) {
      const outcome = outcomes[index];
      if (outcome.error !== undefined) {
        jobs[index].reject(outcome.error);
        continue;
      }
      runAfter(this.backend, afters[index]);
      jobs[index].resolve(outcome.result);
    }
  }
}

type Phase = "add" | "edit" | "remove";
const phases: Record<Phase, [string, string]> = {
  add: ["beforeCreate", "afterCreate"],
  edit: ["beforeUpdate", "afterUpdate"],
  remove: ["beforeRemove", "afterRemove"],
};

const policyOf = (backend: Backend, procedure: Procedure): ServerPolicy | null => {
  if (procedure.model === null || procedure.operation === null) return null;
  return backend.policy.serverHooks(backend.models[procedure.model]);
};

const executePreparedUnchecked = (backend: Backend, prepared: Prepared): unknown => {
  const after: Array<() => void> = [];
  const touched = new Set<string>();
  const result = runPrepared(backend, prepared, after, touched);
  broadcastWrites(backend, [touched]);
  runAfter(backend, after);
  return result;
};

const executePrepared = (backend: Backend, prepared: Prepared): unknown => {
  if (policyOf(backend, prepared.procedure) !== null) throw new HttpError(500, `procedure "${prepared.procedure.name}" needs executeProcedureAsync for $serverPolicy`);
  return executePreparedUnchecked(backend, prepared);
};

const policyRecord = (backend: Backend, prepared: Prepared): Row | null => {
  const operation = prepared.procedure.operation;
  if (operation === "add") return null;
  if (prepared.procedure.model === null) throw new HttpError(500, `procedure "${prepared.procedure.name}" needs a model`);
  return storedOf(backend, prepared.procedure.model, prepared.payload.id as string | number);
};

const runWithPolicy = async (backend: Backend, prepared: Prepared, policy: ServerPolicy): Promise<unknown> => {
  const { procedure, payload, user } = prepared;
  if (procedure.operation === null) throw new HttpError(500, `procedure "${procedure.name}" needs an operation`);
  const [beforePhase, afterPhase] = phases[procedure.operation as Phase];
  const record = policyRecord(backend, prepared);
  const data = procedure.operation === "edit" ? (payload.patch ?? payload) : payload;
  const context = { user, env: backend.env, db: backend.db, model: procedure.model, data, record };
  const beforeFn = policy[beforePhase];
  const before = typeof beforeFn === "function" ? await beforeFn(context) : undefined;
  if (before instanceof Response) throw new HttpError(before.status, (await before.text()) || before.statusText || "policy refused");
  if (before === false) throw new HttpError(403, "the server policy refused");
  if (before !== null && typeof before === "object")
    if (procedure.operation === "edit") prepared.payload = { ...payload, patch: { ...(data as Row), ...(before as Row) } };
    else if (procedure.operation === "add") prepared.payload = { ...payload, ...(before as Row) };

  const result = executePreparedUnchecked(backend, prepared);
  const afterFn = policy[afterPhase];
  if (typeof afterFn === "function")
    try {
      await afterFn({ ...context, data: result, record: procedure.operation === "remove" ? record : result });
    } catch (error) {
      backend.logger?.error(`server policy ${afterPhase}`, error);
    }

  return result;
};

/** Run one procedure in one transaction, then its after-commit work, and answer its result. */
export const executeProcedure = (backend: Backend, name: string, input: Row | null | undefined, user: User | null): unknown => executePrepared(backend, prepare(backend, name, input, user));

/** Run a procedure, using the group-commit queue or the server policy's async phases where the procedure needs them. */
export const executeProcedureAsync = async (backend: Backend, name: string, input: Row | null | undefined, user: User | null): Promise<unknown> => {
  const prepared = prepare(backend, name, input, user);
  const policy = policyOf(backend, prepared.procedure);
  if (policy !== null) return runWithPolicy(backend, prepared, policy);
  if (backend.queue !== null) return backend.queue.enqueue(prepared);
  return executePrepared(backend, prepared);
};

export default { ProcedureQueue, defaultProcedures, defineProcedure, executeProcedure, executeProcedureAsync, makeProcedures, makeTransaction };
