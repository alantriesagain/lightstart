/**
 * @file The session a request carries, over `@lightstart/auth`'s JWT: the
 * bearer token a page sends, and the subprotocol a live socket names it with,
 * since a browser's `WebSocket` sends no `Authorization` header. Sign-in
 * itself is auth's `/api/auth/*`; the backend only reads who a request is.
 */

import type { Context } from "@lightstart/server";

import type { Backend, User } from "../index.ts";
import type { Caller } from "@lightstart/api/server";

/** The websocket subprotocol a live socket names its session with: `new WebSocket(url, [LIVE_PROTOCOL, token])`. */
export const LIVE_PROTOCOL = "light.session";

/** The token an `authorization` header carries. */
export const tokenOf = (c: Context): string | null => c.bearer();

/** The token of a live upgrade: the one its subprotocols carry after `LIVE_PROTOCOL`, else the request's own. */
export const liveTokenOf = (c: Context): string | null => {
  const offered = (c.header("sec-websocket-protocol") ?? "").split(",").map((entry) => entry.trim());
  return offered[0] === LIVE_PROTOCOL && offered[1] ? offered[1] : tokenOf(c);
};

/** The backend's user for an auth caller. */
export const toUser = (caller: NonNullable<Caller>): User => ({
  id: caller.id,
  sub: caller.id,
  admin: caller.admin === true,
  role: caller.admin === true ? "admin" : "user",
});

/** A request carrying `token` as a bearer, for the auth caller to read. */
export const requestOfToken = (token: string): Request =>
  new Request("http://backend.local/", { headers: { authorization: `Bearer ${token}` } });

/** Who a request is, or null. */
export const userOfRequest = async (backend: Backend, request: Request): Promise<User | null> => {
  if (backend.auth === null) return null;
  const caller = await backend.auth.caller(request);
  return caller === null ? null : toUser(caller);
};

/** Who a token belongs to, or null when it is missing, stale or its account is gone. */
export const userOfToken = async (backend: Backend, token: string | null): Promise<User | null> => {
  if (token === null || token === "") return null;
  return userOfRequest(backend, requestOfToken(token));
};

export default { LIVE_PROTOCOL, liveTokenOf, requestOfToken, toUser, tokenOf, userOfRequest, userOfToken };
