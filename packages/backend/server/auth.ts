/**
 * @file Sign-in for the backend is `@lightstart/auth`: its tables live in the
 * backend's SQLite file, its `/api/auth/*` endpoints answer on the backend's
 * app, and its caller reads who each request is. The backend only adds a
 * secret when the environment names none, so a local backend opens without
 * setup; a deploy sets `JWT_SECRET`.
 */

import { randomBytes } from "node:crypto";
import { authEndpoints, authModels, callerFromRequest, mailerFrom } from "@lightstart/auth/server";
import { applySchema } from "@lightstart/light/model/sql-builder";
import { d1Of } from "@lightstart/sqlite/d1";
import type { SqlDatabase } from "@lightstart/sqlite";
import type { Mailer } from "@lightstart/auth/server";

import { lightModels } from "../engine/light-schema.ts";

import type { AuthContext, Backend, CreateOptions } from "../index.ts";

/** The auth secret: the environment's `JWT_SECRET`, or one made once and kept in `_backend_meta`. */
const secretOf = (db: SqlDatabase, env: Record<string, unknown>): string => {
  const declared = env["JWT_SECRET"];
  if (typeof declared === "string" && declared !== "") return declared;
  db.exec("CREATE TABLE IF NOT EXISTS _backend_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  db.prepare("INSERT OR IGNORE INTO _backend_meta (key, value) VALUES ('secret', ?)").run([randomBytes(32).toString("base64url")]);
  const meta = db.prepare("SELECT value FROM _backend_meta WHERE key = 'secret'").get();
  if (meta === null) throw new Error("the backend has no auth secret");
  return String(meta["value"]);
};

/**
 * Set up sign-in on `backend`: the auth tables, the environment its caller
 * reads, and the mailer its codes go through.
 */
export const openAuth = (backend: Backend, options: Pick<CreateOptions, "mailer"> = {}): AuthContext => {
  const db = backend.db;
  const models: Record<string, Record<string, unknown>> = {};
  for (const [name, schema] of Object.entries(authModels)) if (backend.models[name] === undefined) models[name] = schema as unknown as Record<string, unknown>;
  applySchema(db, lightModels(models) as never);
  const env = { ...backend.env, JWT_SECRET: secretOf(db, backend.env) };
  const mailer: Mailer = options.mailer ?? mailerFrom(env, (line) => console.log(line));
  const caller = callerFromRequest(env, () => d1Of(db));
  const auth: AuthContext = { caller, mailer, env };
  backend.auth = auth;
  return auth;
};

/** The auth endpoints the backend app serves. */
export const backendAuthEndpoints = (auth: AuthContext) => authEndpoints({ mailer: auth.mailer });

export default { backendAuthEndpoints, openAuth };
