/// <reference lib="dom" />
/**
 * @file The `server` store adapter type: light's store over a self-hosted
 * backend's HTTP routes, so a model read is a generated view
 * (`GET /db/v/<model>`) and a write is a generated procedure
 * (`POST /db/p/<model>.add|edit|remove`), the server running the model's
 * permissions, hooks and validation again. A model a query has read is
 * followed over one `/db/live` socket: when the server re-sends its view, the
 * adapter emits light's `modelChanged` with `action: "sync"`, and every bound
 * query of the model fetches again. It uses `fetch` and `WebSocket` only, so
 * it runs in a page or in a model worker.
 *
 * `configureBackend({ url, token, fetch, WebSocket })` sets where `/db` lives
 * (the app's own origin by default), the bearer-token provider, and the
 * transport a test reads through.
 */

import { appUrl } from "@lightstart/app/base.ts";
import type { App } from "@lightstart/app";
import { AdapterType } from "@lightstart/app/stores.ts";
import type { ModelSchema, QueryOptions, QueryPage, Row, StorageAdapter, WhereClause, WriteOptions } from "@lightstart/light/model/types.ts";
import { modelChanged } from "@lightstart/light/model/events";

import { Client } from "./client.ts";

/** What `configureBackend` sets: another origin, the token provider, and the transport. */
export interface BackendOptions {
  /** Where `/db` lives; the app's own origin when absent. */
  url?: string;
  /** Answers the bearer token to send, or null for none; may be async (auth plugs in here). */
  token?: () => string | null | Promise<string | null>;
  /** How requests are made; the global `fetch` when absent (a test passes a fake). */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** The websocket constructor; the global `WebSocket` when absent. */
  WebSocket?: typeof WebSocket;
}

let configured: BackendOptions = {};

/** Set the origin, the token provider or the transport the `server` store uses. */
export const configureBackend = (options: BackendOptions): void => {
  configured = { ...configured, ...options };
};

const RETRY_MIN = 500;
const RETRY_MAX = 15000;

const baseOf = (at: string): string => {
  const declared = configured.url;
  if (typeof declared === "string" && declared !== "") return declared.replace(/\/$/, "");
  if (at !== "") return at.replace(/\/$/, "");
  const origin = appUrl("");
  if (origin !== "" && origin !== "/") return origin.replace(/\/$/, "");
  return "";
};

/** One backend's store over its `/db` routes. */
class BackendStorage implements StorageAdapter {
  [extra: string]: unknown;
  type = "server";
  client: Client | null = null;
  socket: WebSocket | null = null;
  followed: Set<string> | null = null;
  initial: Set<string> | null = null;
  retry = RETRY_MIN;
  closing = false;
  readonly base: string;
  readonly token: (() => string | null | Promise<string | null>) | undefined;

  constructor(base: string, token: (() => string | null | Promise<string | null>) | undefined) {
    this.base = base;
    this.token = token;
  }

  private async tokenNow(): Promise<string | null> {
    if (this.token === undefined) return null;
    return await this.token();
  }

  init(): Promise<unknown> {
    if (this.client !== null) return Promise.resolve(true);
    this.client = new Client({
      base: `${this.base}/db`,
      fetch: configured.fetch ?? ((url, init) => globalThis.fetch(url, init)),
      WebSocket: configured.WebSocket ?? globalThis.WebSocket,
    });
    this.followed = new Set();
    this.initial = new Set();
    return Promise.resolve(true);
  }

  private requireClient(): Client {
    if (this.client === null) throw new Error("the server store is not initialized");
    return this.client;
  }

  private async api(model: string) {
    const client = this.requireClient();
    client.setToken(await this.tokenNow());
    return client.model(model);
  }

  private follow(model: string): void {
    if (this.followed === null || this.followed.has(model) || typeof this.client?.Socket !== "function") return;
    this.followed.add(model);
    if (this.socket === null) void this.connect();
    else if (this.socket.readyState === 1) this.sendSubscribe(model);
  }

  private sendSubscribe(model: string): void {
    if (this.initial === null || this.socket === null) return;
    this.initial.add(model);
    this.socket.send(JSON.stringify({ type: "subscribe", view: model, params: {} }));
  }

  private async connect(): Promise<void> {
    if (this.closing) return;
    const client = this.requireClient();
    client.setToken(await this.tokenNow());
    const socket = client.live();
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.retry = RETRY_MIN;
      if (this.followed !== null) for (const model of this.followed) this.sendSubscribe(model);
    });
    socket.addEventListener("message", (event) => {
      let message: { type?: string; name?: string };
      try {
        message = JSON.parse(String(event.data)) as { type?: string; name?: string };
      } catch {
        return;
      }
      if (message?.type !== "view" || typeof message.name !== "string") return;
      if (this.initial !== null && this.initial.delete(message.name)) return;
      modelChanged.emit({ model: message.name, action: "sync" });
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.closing) return;
      const wait = this.retry;
      this.retry = Math.min(this.retry * 2, RETRY_MAX);
      setTimeout(() => {
        if (this.socket === null && !this.closing) void this.connect();
      }, wait);
    });
  }

  async get(model: string, id: string | number): Promise<Row | null> {
    this.follow(model);
    return (await this.api(model)).get(id);
  }

  async query(model: string, options: QueryOptions): Promise<QueryPage> {
    this.follow(model);
    const page = await (await this.api(model)).query(options);
    return { rows: page.rows, total: page.total };
  }

  async count(model: string, where?: WhereClause): Promise<number> {
    return (await this.api(model)).count(where ?? {});
  }

  async exists(model: string, where?: WhereClause): Promise<boolean> {
    return (await (await this.api(model)).count(where ?? {})) > 0;
  }

  async insert(model: string, row: Row, _opts?: WriteOptions): Promise<Row> {
    return (await this.api(model)).add(row) as Promise<Row>;
  }

  async insertMany(model: string, rows: Row[], _opts?: WriteOptions): Promise<Row[]> {
    const stored: Row[] = [];
    for (const row of rows) stored.push((await (await this.api(model)).add(row)) as Row);
    return stored;
  }

  async update(model: string, row: Row, options?: WriteOptions): Promise<Row> {
    const patch = options?.patch ?? row;
    return (await this.api(model)).edit(row.id as string | number, patch) as Promise<Row>;
  }

  async delete(model: string, id: string | number): Promise<unknown> {
    return (await this.api(model)).remove(id);
  }

  supportsOperator(operator: string): boolean {
    return ["=", ">", ">=", "<", "<=", "!=", "<>", "in", "not in", "has", "has all", "like", "ilike", "is null", "is not null"].includes(operator);
  }

  async close(): Promise<unknown> {
    this.closing = true;
    this.socket?.close();
    this.socket = null;
    return true;
  }
}

/** The `server` adapter type: light's models over a self-hosted backend's HTTP routes. */
export class BackendAdapterType extends AdapterType {
  readonly name = "server";

  open(_app: App, _store: string, at: string, _models: Record<string, ModelSchema>, _main: boolean): Promise<StorageAdapter> {
    return Promise.resolve(new BackendStorage(baseOf(at), configured.token));
  }
}

export default BackendAdapterType;
