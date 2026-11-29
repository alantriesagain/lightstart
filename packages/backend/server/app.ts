/**
 * @file The HTTP surface of a backend: `GET /db/v/<view>` reads, `POST
 * /db/p/<procedure>` writes, `/api/auth/*` is `@lightstart/auth` over the
 * backend's own SQLite file, and `GET /db/live` upgrades to the view
 * subscription channel. Every route resolves the session before it runs, so a
 * view or a procedure never sees an untrusted user object.
 */

import { empty, fail, fresh, HttpError, json, text, upgrade } from "@lightstart/server";
import { SameOrigin } from "@lightstart/server/same-origin";
import { SecurityHeaders } from "@lightstart/server/security-headers";
import { serverApp } from "@lightstart/api/server";
import { d1Of } from "@lightstart/sqlite/d1";

import { backendAuthEndpoints } from "./auth.ts";
import { LIVE_PROTOCOL, liveTokenOf, userOfRequest, userOfToken } from "../engine/session.ts";
import { runView } from "../engine/views.ts";

import type { Context } from "@lightstart/server";
import type { Backend, Row, User } from "../index.ts";

const etagOf = (backend: Backend): string => `"${backend.epoch}-v${backend.version}"`;

const userOf = async (backend: Backend, c: Context): Promise<User | null> => userOfRequest(backend, await c.request());

const readEtag = (backend: Backend, user: User | null, name: string, search: string, reads: string[]): string =>
  `"${backend.stamp(reads)}-${user?.id ?? "anon"}-${name}-${encodeURIComponent(search)}"`;

const sqliteFailure = (_c: Context, error: unknown) => {
  if (error instanceof HttpError) return null;
  const message = error instanceof Error ? error.message : String(error);
  if (/(UNIQUE|PRIMARY KEY) constraint failed/i.test(message)) return fail("the write conflicts with a stored row", 409);
  if (/constraint failed/i.test(message)) return fail("the write breaks a constraint of the table", 400);
  return null;
};

const readView = async (backend: Backend, c: Context) => {
  const name = c.param("name") ?? "";
  const view = backend.views.get(name);
  if (view === undefined) return fail(`no view "${name}"`, 404);
  const user = await userOf(backend, c);
  const etag = readEtag(backend, user, name, c.search, view.reads);
  if (fresh(c, etag)) return empty(304).header("cache-control", "no-cache").header("etag", etag);
  const body = runView(backend.db, view, new URLSearchParams(c.search), user);
  return text(body, 200).header("content-type", "application/json; charset=utf-8").header("cache-control", "no-cache").header("etag", etag);
};

const writeProcedure = async (backend: Backend, c: Context) => {
  const name = c.param("name") ?? "";
  const body = await c.json();
  const input = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Row) : undefined;
  const result = await backend.runProcedureAsync(name, input, await userOf(backend, c));
  return json(result === undefined ? { ok: true } : result, 200).header("etag", etagOf(backend));
};

/** The app a backend serves. */
export const backendApp = (backend: Backend) => {
  const auth = backend.auth;
  if (auth === null) throw new Error("the backend has no auth configured");
  const app = serverApp({
    models: {},
    endpoints: backendAuthEndpoints(auth),
    db: () => d1Of(backend.db),
    caller: (request) => auth.caller(request),
    env: auth.env,
  });
  if (backend.logger) app.logTo(backend.logger);
  app.plugin(new SameOrigin());
  app.plugin(new SecurityHeaders());
  app.mapError(sqliteFailure);
  app.get("/db/health", () => json({ ok: true, version: backend.version }));
  app.get("/db/v/:name", (c) => readView(backend, c));
  app.post("/db/p/:name", (c) => writeProcedure(backend, c));
  const live = backend.live;
  if (live !== null)
    app.get("/db/live", async (c) => {
      const token = liveTokenOf(c);
      const user = await userOfToken(backend, token);
      const reply = upgrade(c, live.channel(user, token));
      if ((c.header("sec-websocket-protocol") ?? "").startsWith(LIVE_PROTOCOL)) reply.header("sec-websocket-protocol", LIVE_PROTOCOL);
      return reply;
    });
  return app;
};

export default { backendApp };
