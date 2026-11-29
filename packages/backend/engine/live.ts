/**
 * @file A websocket subscription to a view. A client sends
 * `{ "type": "subscribe", "view": "rsvp", "params": { "eventId": "x" } }`,
 * hears the current rows at once, and hears them again after a commit that
 * wrote a model the view reads, when the JSON changed. The re-runs wait for
 * the writes' replies to go out, and subscriptions that would answer the same
 * rows (one view and its parameters, for every reader of a view that reads no
 * user) share one query; the rows are forwarded as the driver's JSON text.
 * Each re-run reads the connection's session again, so a revoked session's
 * socket is closed 4001.
 */

import { Channel } from "@lightstart/server";

import { userOfToken } from "./session.ts";
import { runView } from "./views.ts";

import type { Backend, ConnectionSocket, User, ViewDefinition } from "../index.ts";

const MAX_SUBSCRIPTIONS = 32;

interface Subscription {
  view: string;
  params: Record<string, unknown>;
  search: string;
  last: string;
}

const textOf = (params: Record<string, unknown> | undefined): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) search.set(key, String(value));
  return search.toString();
};

class Connection extends Channel {
  readonly hub: LiveHub;
  user: User | null;
  readonly token: string | null;
  socket: ConnectionSocket | null;
  private readonly subscriptions: Subscription[];

  constructor(hub: LiveHub, user: User | null, token: string | null) {
    super();
    this.hub = hub;
    this.user = user;
    this.token = token;
    this.socket = null;
    this.subscriptions = [];
  }

  open(socket: ConnectionSocket): void {
    this.socket = socket;
    this.hub.connections.add(this);
  }

  message(socket: ConnectionSocket, text: string): void {
    let message: { type?: string; view?: unknown; params?: Record<string, unknown> };
    try {
      message = JSON.parse(text) as { type?: string; view?: unknown; params?: Record<string, unknown> };
    } catch {
      socket.send(JSON.stringify({ type: "error", error: "malformed message" }));
      return;
    }
    if (message?.type === "unsubscribe") {
      const at = this.subscriptions.findIndex((sub) => sub.view === message.view && sub.search === textOf(message.params));
      if (at >= 0) this.subscriptions.splice(at, 1);
      return;
    }
    if (message?.type !== "subscribe" || typeof message.view !== "string") {
      socket.send(JSON.stringify({ type: "error", error: "expected a subscribe message" }));
      return;
    }
    const subscription: Subscription = { view: message.view, params: message.params ?? {}, search: textOf(message.params), last: "" };
    const at = this.subscriptions.findIndex((sub) => sub.view === subscription.view && sub.search === subscription.search);
    if (at >= 0) this.subscriptions.splice(at, 1);
    else if (this.subscriptions.length >= MAX_SUBSCRIPTIONS) {
      socket.send(JSON.stringify({ type: "error", error: "too many subscriptions" }));
      return;
    }
    this.subscriptions.push(subscription);
    void this.hub.send(this, subscription);
  }

  close(_socket: ConnectionSocket, _code: number, _reason: string): void {
    this.hub.connections.delete(this);
  }

  subs(): Subscription[] {
    return this.subscriptions;
  }
}

/** The live subscriptions of one backend. */
export class LiveHub {
  readonly backend: Backend;
  readonly connections: Set<Connection>;
  scheduled: boolean;

  constructor(backend: Backend) {
    this.backend = backend;
    this.connections = new Set();
    this.scheduled = false;
  }

  channel(user: User | null, token: string | null = null): Connection {
    return new Connection(this, user, token);
  }

  private async userOf(connection: Connection): Promise<User | null> {
    if (connection.token === null) return connection.user;
    return userOfToken(this.backend, connection.token);
  }

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    later(() => {
      const written = new Set<string>();
      for (const model of this.backend.pendingWrites) written.add(model);
      this.backend.pendingWrites.clear();
      this.scheduled = false;
      void this.notifyChanged(written);
    });
  }

  private async current(connection: Connection): Promise<User | null> {
    const socket = connection.socket;
    if (socket === null) return null;
    const user = await this.userOf(connection);
    if (connection.socket !== socket) return null;
    if (user === null && connection.token !== null) {
      socket.close(4001, "session revoked");
      connection.socket = null;
      return null;
    }
    connection.user = user;
    return user;
  }

  private deliver(connection: Connection, subscription: Subscription, user: User | null, shared: Map<string, string | null> | null): void {
    const socket = connection.socket;
    if (socket === null) return;
    const view = this.backend.views.get(subscription.view);
    const key = view === undefined ? "" : `${audienceOf(view, user)}|${subscription.view}|${subscription.search}`;
    let text = shared === null ? undefined : shared.get(key);
    if (text === undefined) {
      try {
        if (view === undefined) throw new Error(`no view "${subscription.view}"`);
        text = runView(this.backend.db, view, new URLSearchParams(subscription.search), user);
      } catch (error) {
        text = null;
        const message = error instanceof Error ? error.message : String(error);
        if (subscription.last !== `error:${message}`) {
          subscription.last = `error:${message}`;
          socket.send(JSON.stringify({ type: "error", view: subscription.view, error: message }));
        }
      }
      if (shared !== null) shared.set(key, text);
    }
    if (text === null || text === subscription.last) return;
    subscription.last = text;
    socket.send(`{"type":"view","name":${JSON.stringify(subscription.view)},"params":${JSON.stringify(subscription.params)},"data":${text}}`);
  }

  async send(connection: Connection, subscription: Subscription): Promise<void> {
    const user = await this.current(connection);
    if (connection.socket === null) return;
    this.deliver(connection, subscription, user, null);
  }

  async notifyChanged(written: Set<string> | null = null): Promise<void> {
    const shared = new Map<string, string | null>();
    for (const connection of this.connections) {
      if (connection.subs().length === 0) continue;
      let user: User | null = null;
      let resolved = false;
      for (const subscription of connection.subs()) {
        const view = this.backend.views.get(subscription.view);
        if (view !== undefined && !touches(view, written)) continue;
        if (!resolved) {
          user = await this.current(connection);
          resolved = true;
        }
        if (connection.socket === null) break;
        this.deliver(connection, subscription, user, shared);
      }
    }
  }
}

const touches = (view: ViewDefinition, written: Set<string> | null): boolean => {
  if (written === null || view.reads.length === 0 || written.has("*")) return true;
  for (const model of view.reads) if (written.has(model)) return true;
  return false;
};

const audienceOf = (view: ViewDefinition, user: User | null): string => {
  const personal = view.ownerField !== null || view.sql.includes(":auth.");
  if (user === null) return "anon";
  if (personal) return `user:${user.id}`;
  return user.admin === true ? "admin" : "user";
};

const later = (fn: () => void): void => {
  if (typeof setImmediate === "function") setImmediate(fn);
  else setTimeout(fn, 0);
};

export default { LiveHub };
