/// <reference lib="dom" />
/**
 * @file The browser and native client of a backend: views, procedures and the
 * live channel, plus the same surface shaped as a model so `Model.x`-style
 * calls read a generated view and write a generated procedure. It imports
 * nothing from node, so a page can load it directly.
 */

import type { QueryOptions, Row, WhereClause } from "@lightstart/light/model";

const jsonOf = (value: Record<string, unknown>): string => {
  const search = new URLSearchParams();
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    if (key.startsWith("_") && (typeof entry === "object" || Array.isArray(entry))) search.set(key, JSON.stringify(entry));
    else if (Array.isArray(entry)) search.set(key, entry.join(","));
    else search.set(key, String(entry));
  }
  return search.toString();
};

const orderOf = (order: string | Array<{ field: string; direction?: string }> | null | undefined): string | null | undefined => {
  if (order === undefined || order === null || typeof order === "string") return order;
  return order.map((part) => part.field + (String(part.direction).toUpperCase() === "DESC" ? " DESC" : " ASC")).join(", ");
};

const liveUrl = (base: string): string => {
  if (/^https?:/.test(base)) return base.replace(/^http/, "ws") + "/live";
  const location = globalThis.location;
  const scheme = location?.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location?.host ?? "localhost"}${base}/live`;
};

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** A client over one backend's `/db` routes. */
export class Client {
  readonly base: string;
  readonly fetcher: Fetcher;
  readonly Socket: typeof WebSocket;
  token: string | null;

  constructor({ base = "/db", fetch: fetcher = (url, init) => globalThis.fetch(url, init), WebSocket: Socket = globalThis.WebSocket, token = null }: { base?: string; fetch?: Fetcher; WebSocket?: typeof WebSocket; token?: string | null } = {}) {
    this.base = base;
    this.fetcher = fetcher;
    this.Socket = Socket;
    this.token = token;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.token !== null) headers["authorization"] = `Bearer ${this.token}`;
    const response = await this.fetcher(this.base + path, {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const data: unknown = text === "" ? null : JSON.parse(text);
    if (response.ok === false) {
      const message = data !== null && typeof data === "object" && "error" in data ? String((data as { error?: unknown }).error) : response.statusText;
      const error = new Error(message) as Error & { status: number };
      error.status = response.status;
      throw error;
    }
    return data;
  }

  view(name: string) {
    const client = this;
    return {
      openNow(params: Record<string, unknown> = {}): Promise<unknown> {
        const search = jsonOf(params);
        return client.call("GET", `/v/${name}${search === "" ? "" : `?${search}`}`);
      },
      async count(params: Record<string, unknown> = {}): Promise<number> {
        const search = jsonOf({ ...params, _count: 1 });
        return (await client.call("GET", `/v/${name}?${search}`) as { count: number }).count;
      },
      live(params: Record<string, unknown>, onData: (data: unknown, message: unknown) => void): () => void {
        return client.subscribe(name, params, onData);
      },
    };
  }

  procedure(name: string) {
    const client = this;
    return {
      run(input: Record<string, unknown> = {}): Promise<unknown> {
        return client.call("POST", `/p/${name}`, input);
      },
    };
  }

  model(name: string) {
    const client = this;
    const view = client.view(name);
    return {
      async get(id: string | number): Promise<Row | null> {
        return ((await view.openNow({ _where: { id }, _limit: 1 })) as Row[])[0] ?? null;
      },
      query(options: QueryOptions<Row> = {}): Promise<{ rows: Row[]; total: number }> {
        return view.openNow({ _where: options.where, _order: orderOf(options.order as string | Array<{ field: string; direction?: string }> | undefined), _limit: options.limit, _offset: options.offset, _total: 1 }) as Promise<{ rows: Row[]; total: number }>;
      },
      count(where: WhereClause = {}): Promise<number> {
        return view.count({ _where: where });
      },
      add(row: Row): Promise<unknown> {
        return client.procedure(`${name}.add`).run(row);
      },
      edit(id: string | number, patch: Record<string, unknown>): Promise<unknown> {
        return client.procedure(`${name}.edit`).run({ id, patch });
      },
      remove(id: string | number): Promise<unknown> {
        return client.procedure(`${name}.remove`).run({ id });
      },
    };
  }

  live(): WebSocket {
    return this.token === null ? new this.Socket(liveUrl(this.base)) : new this.Socket(liveUrl(this.base), ["light.session", this.token]);
  }

  subscribe(name: string, params: Record<string, unknown> = {}, onData: (data: unknown, message: unknown) => void): () => void {
    const socket = this.live();
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "subscribe", view: name, params })));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as { type?: string; name?: string; data?: unknown };
      if (message.type === "view" && message.name === name) onData(message.data, message);
    });
    return () => socket.close();
  }
}

/** Make the client of the backend at `base`. */
export const createClient = (options: ConstructorParameters<typeof Client>[0] = {}): Client => new Client(options);

export default { Client, createClient };
