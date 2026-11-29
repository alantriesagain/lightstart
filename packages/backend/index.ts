/**
 * @file `@lightstart/backend`: the shapes of a self-hosted backend. One
 * `Backend` holds the database, the schemas it serves, its views and
 * procedures, the policy around them and the live subscriptions; a
 * `Transaction` is what a procedure body writes through.
 */

import type { ModelSchema, QueryOptions, Row, WhereClause } from "@lightstart/light/model";
import type { SqlWriter } from "@lightstart/light/model/sql";
import type { SqlDatabase } from "@lightstart/sqlite";
import type { Store } from "@lightstart/light/model";
import type { App, Channel, Socket } from "@lightstart/server";
import type { Caller } from "@lightstart/api/server";
import type { Mailer } from "@lightstart/auth/server";

export type { ModelSchema, QueryOptions, Row, WhereClause } from "@lightstart/light/model";
export type { Caller, Mailer };

declare module "@lightstart/light/model" {
  interface ModelSchemaDirectives {
    $permissions?: ModelPermissions;
    $serverPolicy?: string;
  }
}

export type Schema = ModelSchema;

/** The `$permissions` block a schema carries. */
export interface ModelPermissions {
  ownerField?: unknown;
  fields?: { public?: unknown };
  public?: unknown;
  [operation: string]: unknown;
}

/** The caller a request names; `null` when it carries no session. */
export interface User {
  id: string;
  sub?: string;
  email?: string;
  admin?: boolean;
  role?: string;
  [key: string]: unknown;
}

/** What a permission check answers. */
export interface PermissionDecision {
  allowed: boolean;
  reason?: string;
  filterByOwner?: boolean;
  ownerField?: string;
}

export type FieldDefinition = Record<string, unknown>;

/** A declared view, before `defineView` fills its defaults. */
export interface ViewSpec {
  name: string;
  sql: string;
  params?: Record<string, FieldDefinition>;
  auth?: string;
  ownerField?: string | null;
  reads?: string[];
}

/** A view the backend runs: one SQL statement and how to authorise it. */
export interface ViewDefinition {
  name: string;
  sql: string;
  params: Record<string, FieldDefinition>;
  auth: string;
  ownerField: string | null;
  publicFields: string[] | null;
  reads: string[];
  schema?: Schema;
  generated: boolean;
}

/** The schema-aware write api a procedure reaches as `tx.models[model]`. */
export interface ModelApi {
  add(data: Row): Row;
  addMany(rows: Row[]): Row[];
  edit(id: string | number, patch: Row): Row;
  remove(id: string | number): boolean;
  get(id: string | number): Row | null;
  query(options?: QueryOptions<Row>): Row[];
  count(where?: WhereClause): number;
}

/** What one procedure body receives: SQL, the model apis, and after-commit work. */
export interface Transaction {
  sql(strings: TemplateStringsArray, ...values: unknown[]): unknown;
  query(text: string, values?: unknown[]): unknown;
  run(text: string, values?: unknown[]): unknown;
  after(fn: () => void): void;
  models: Record<string, ModelApi>;
  user: User | null;
}

export type ProcedureRun = (tx: Transaction, input: Row, user: User | null) => unknown;

/** A declared procedure, before `defineProcedure` fills its defaults. */
export interface ProcedureSpec {
  name: string;
  input?: Record<string, unknown> | null;
  auth?: string;
  writes?: string[];
  model?: string | null;
  operation?: string | null;
  run: ProcedureRun;
}

/** A procedure the backend runs. */
export interface Procedure {
  name: string;
  input: Record<string, unknown> | null;
  auth: string;
  writes: string[];
  model: string | null;
  operation: string | null;
  run: ProcedureRun;
  generated: boolean;
}

/** A procedure checked against its auth and input, ready to run. */
export interface Prepared {
  procedure: Procedure;
  payload: Row;
  user: User | null;
}

/** One async phase of a `$serverPolicy` module. */
export type ServerPolicyPhase = (context: Record<string, unknown>) => unknown;

/** A `$serverPolicy` module's `before*` and `after*` functions. */
export interface ServerPolicy {
  [phase: string]: ServerPolicyPhase | undefined;
}

/** The rules over a schema, the engine's only way to ask. */
export interface Policy {
  level(schema: Schema, operation: string): string;
  ownerField(schema: Schema): string | null;
  publicFields(schema: Schema): string[] | null;
  check(schema: Schema, operation: string, user: User | null, row?: Row | null): PermissionDecision;
  stampOwner(schema: Schema, data: Row, user: User | null): Row;
  lockOwner(schema: Schema, data: Row, user: User | null): Row;
  serverHooks(schema: Schema): ServerPolicy | null;
}

/** The epoch and per-model counters a backend reads and bumps. */
export interface StampCache {
  epoch: string;
  refresh(): void;
  mark(): void;
  version(): number;
  stamp(reads?: string[]): string;
}

/** The cross-worker commit channel, or the shape `openBroadcast` answers past `:memory:`. */
export interface BroadcastBus {
  post(models: Set<string>): void;
  close(): void;
}

/** Who a request is and the mailer a sign-in code goes through. */
export interface AuthContext {
  caller(request: Request): Promise<Caller>;
  mailer: Mailer;
  env: Record<string, unknown>;
}

export interface Logger {
  error: (what: string, error: unknown) => void;
}

/** The live subscription hub a backend may run. */
export interface LiveHub {
  connections: Set<unknown>;
  channel(user: User | null, token?: string | null): Channel;
  schedule(): void;
  notifyChanged(written?: Set<string> | null): void;
}

/** The group-commit queue a backend may run. */
export interface ProcedureQueue {
  enqueue(prepared: Prepared): Promise<unknown>;
}

/** One open backend. */
export interface Backend {
  db: SqlDatabase;
  store: Store;
  writer: SqlWriter;
  models: Record<string, Schema>;
  policies: Record<string, ServerPolicy>;
  env: Record<string, unknown>;
  auth: AuthContext | null;
  logger: Logger | null;
  policy: Policy;
  views: Map<string, ViewDefinition>;
  procedures: Map<string, Procedure>;
  live: LiveHub | null;
  app: App;
  queue: ProcedureQueue | null;
  pendingWrites: Set<string>;
  stamps: StampCache;
  broadcast: BroadcastBus | null;
  readonly epoch: string;
  readonly version: number;
  stamp(reads?: string[]): string;
  runView(name: string, params?: Record<string, unknown>, user?: User | null): string;
  runProcedure(name: string, input?: Row, user?: User | null): unknown;
  runProcedureAsync(name: string, input?: Row, user?: User | null): Promise<unknown>;
  close(): Promise<void>;
}

/** What `createBackend` takes. */
export interface CreateOptions {
  db?: SqlDatabase | null;
  dbPath?: string | null;
  driver?: { open(path: string): SqlDatabase } | null;
  models?: Array<{ name: string; schema: Schema }> | Record<string, Schema>;
  views?: ViewSpec[];
  procedures?: ProcedureSpec[];
  policies?: Record<string, ServerPolicy>;
  env?: Record<string, unknown>;
  live?: boolean;
  groupCommit?: boolean;
  closeDb?: boolean;
  mailer?: Mailer | null;
  policy?: Policy | null;
}

export type ConnectionSocket = Socket;
