// The relay: an HTTP server on a worker's loopback that forwards model requests to a provider's API
// with the key the worker holds (REMOTE.md, "Keys on another machine"). A request to
// `/<provider id>/<rest>` goes to that provider's baseUrl + `/<rest>` with the method, body and
// headers passed through except the host and any incoming auth header, which is replaced by the
// provider's key. The response streams back as it arrives. A provider with no key here is refused.
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { log } from "@lightstart/lib/log.ts";
import { Auth } from "../light-agent/auth.ts";
import { UrlParts } from "../light-agent/http/stream.ts";
import { ModelRegistry, OPENAI_API, Provider } from "../light-agent/model/registry.ts";

export const DEFAULT_RELAY_PORT = 7470;

/** Whether `host` is the loopback alone: the relay never listens where another machine could reach it. */
export const isLoopback = (host: string): boolean => host === "localhost" || host === "::1" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);

export class RelayOptions {
  /** The port; 0 picks a free one (tests). */
  port = DEFAULT_RELAY_PORT;
  bind = "127.0.0.1";
}

/** A request path taken apart: the provider id and the rest of the path with its query. */
export class RelayRoute {
  readonly provider: string;
  readonly rest: string;

  constructor(provider: string, rest: string) {
    this.provider = provider;
    this.rest = rest;
  }

  static of(url: string): RelayRoute | null {
    const path = url.startsWith("/") ? url.slice(1) : url;
    const slash = path.indexOf("/");
    if (slash <= 0) return null;
    return new RelayRoute(decodeURIComponent(path.slice(0, slash)), path.slice(slash + 1));
  }
}

const failed = (res: ServerResponse, status: number, message: string): void => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-cache" });
  res.end(JSON.stringify({ error: message }));
};

const readBody = (req: IncomingMessage): Promise<Buffer> =>
  new Promise((settle) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => settle(Buffer.concat(chunks)));
    req.on("error", () => settle(Buffer.concat(chunks)));
  });

/** The request's headers without the host and the incoming auth, which the provider's key replaces. */
const forwardableHeaders = (headers: IncomingHttpHeaders): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const name of Object.keys(headers)) {
    const low = name.toLowerCase();
    if (low === "host" || low === "x-api-key" || low === "authorization" || low === "content-length" || low === "transfer-encoding" || low === "connection" || low === "keep-alive") continue;
    const value = headers[name];
    if (typeof value === "string") out[name] = value;
    else if (Array.isArray(value) && value.length > 0) out[name] = value.join(", ");
  }
  return out;
};

export class Relay {
  readonly registry: ModelRegistry;
  readonly auth: Auth;
  port = 0;
  bind = "";
  /** Hears a line for the log (the app's log by default). */
  onLog: ((line: string) => void) | null = null;
  private server: Server | null = null;

  constructor(registry: ModelRegistry, auth: Auth) {
    this.registry = registry;
    this.auth = auth;
  }

  note(line: string): void {
    const fn = this.onLog;
    if (fn !== null) fn(line);
    else log(line);
  }

  /** Listen; settles "" once it does, else why not. */
  start(o: RelayOptions): Promise<string> {
    return new Promise((settle) => {
      if (!isLoopback(o.bind)) {
        settle("the relay listens on the loopback alone; " + o.bind + " is not one");
        return;
      }
      const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        void this.handle(req, res);
      });
      let settled = false;
      const done = (why: string): void => {
        if (settled) return;
        settled = true;
        settle(why);
      };
      server.on("error", (err: Error) => done(err.message));
      server.listen(o.port, o.bind, () => {
        const address = server.address();
        this.port = address !== null && typeof address === "object" ? address.port : 0;
        this.bind = o.bind;
        this.server = server;
        done("");
      });
    });
  }

  stop(): void {
    const server = this.server;
    this.server = null;
    if (server !== null) server.close();
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = Date.now();
    const url = req.url ?? "/";
    const at = url.indexOf("?");
    const path = at < 0 ? url : url.slice(0, at);
    const route = RelayRoute.of(url);
    if (route === null) {
      failed(res, 404, "a request names a provider: /<provider id>/<path>");
      this.note("relay - " + path + " 404 " + String(Date.now() - started) + " ms");
      return;
    }
    const provider: Provider | null = this.registry.provider(route.provider);
    if (provider === null) {
      failed(res, 404, "no provider " + route.provider);
      this.note("relay " + route.provider + " " + path + " 404 " + String(Date.now() - started) + " ms");
      return;
    }
    const key = this.auth.keyFor(provider);
    if (key.length === 0) {
      failed(res, 502, "no key for " + provider.name + " on this worker");
      this.note("relay " + provider.id + " " + path + " 502 " + String(Date.now() - started) + " ms");
      return;
    }
    const body = await readBody(req);
    const base = provider.baseUrl.replace(/\/+$/, "");
    const upstreamUrl = base + "/" + route.rest;
    const parts = UrlParts.parse(upstreamUrl);
    if (parts === null) {
      failed(res, 502, "provider " + provider.name + " has no http base URL");
      this.note("relay " + provider.id + " " + path + " 502 " + String(Date.now() - started) + " ms");
      return;
    }
    const headers = forwardableHeaders(req.headers);
    headers["content-length"] = String(body.length);
    if (provider.api === OPENAI_API) headers["authorization"] = "Bearer " + key;
    else headers["x-api-key"] = key;
    const options = { method: req.method ?? "POST", host: parts.host, port: parts.port, path: parts.path, headers };
    const upstream = parts.secure ? httpsRequest(options, (up: IncomingMessage) => this.answer(up, res, provider, path, started)) : httpRequest(options, (up: IncomingMessage) => this.answer(up, res, provider, path, started));
    upstream.on("error", (err: Error) => {
      if (!res.headersSent) failed(res, 502, "the provider " + provider.name + " could not be reached: " + err.message);
      else res.destroy();
      this.note("relay " + provider.id + " " + path + " 502 " + String(Date.now() - started) + " ms");
    });
    req.on("aborted", () => upstream.destroy());
    upstream.end(body);
  }

  private answer(up: IncomingMessage, res: ServerResponse, provider: Provider, path: string, started: number): void {
    const status = up.statusCode ?? 502;
    const headers: Record<string, string> = {};
    for (const name of Object.keys(up.headers)) {
      const low = name.toLowerCase();
      if (low === "content-length" || low === "transfer-encoding" || low === "connection" || low === "keep-alive") continue;
      const value = up.headers[name];
      if (typeof value === "string") headers[name] = value;
      else if (Array.isArray(value) && value.length > 0) headers[name] = value.join(", ");
    }
    res.writeHead(status, headers);
    res.flushHeaders();
    up.on("data", (chunk: Buffer) => res.write(chunk));
    up.on("end", () => {
      res.end();
      this.note("relay " + provider.id + " " + path + " " + String(status) + " " + String(Date.now() - started) + " ms");
    });
    up.on("error", () => res.destroy());
  }
}
