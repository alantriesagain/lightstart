// The loopback HTTP pieces the hub and the peers bridge share: a request URL, plain and JSON
// answers, bearer tokens, private-address checks, a port to listen on, a process liveness check and
// a state file readable by the user alone. Nothing here is git's.
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { dirname } from "node:path";
import { writeAtomic } from "@lightstart/lib/fs.ts";

export const base64url = (b: Buffer): string => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const newToken = (): string => base64url(randomBytes(32));

/** The path and the query of a request URL. */
export class RequestUrl {
  readonly path: string;
  readonly query: string;

  constructor(url: string) {
    const at = url.indexOf("?");
    this.path = at < 0 ? url : url.slice(0, at);
    this.query = at < 0 ? "" : url.slice(at + 1);
  }

  param(name: string): string {
    for (const pair of this.query.split("&")) {
      const eq = pair.indexOf("=");
      const key = eq < 0 ? pair : pair.slice(0, eq);
      if (key === name) return decodeURIComponent(eq < 0 ? "" : pair.slice(eq + 1));
    }
    return "";
  }
}

export const plain = (res: ServerResponse, status: number, text: string): void => {
  res.writeHead(status, { "content-type": "text/plain", "cache-control": "no-cache" });
  res.end(text + "\n");
};

export const json = (res: ServerResponse, status: number, value: unknown): void => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-cache" });
  res.end(JSON.stringify(value));
};

const headerText = (req: IncomingMessage, name: string): string => {
  const v = req.headers[name];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.length > 0) return v[0];
  return "";
};

/** The bearer token of `req`, "" when it carries none. */
export const bearerOf = (req: IncomingMessage): string => {
  const auth = headerText(req, "authorization");
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
};

/** Whether `address` is on a private network (or the machine itself); IPv4-mapped IPv6 counts as its IPv4. */
export const isPrivateAddress = (address: string): boolean => {
  let a = address;
  if (a.startsWith("::ffff:")) a = a.slice(7);
  if (a === "::1" || a === "::") return true;
  if (a.includes(":")) {
    const low = a.toLowerCase();
    return low.startsWith("fe80:") || low.startsWith("fc") || low.startsWith("fd");
  }
  const parts = a.split(".").map((p: string) => Number(p));
  if (parts.length !== 4 || parts.some((n: number) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10 || parts[0] === 127) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  return false;
};

/** `address` as a peer is recorded: an IPv4 mapped into IPv6 (`::ffff:1.2.3.4`) as its IPv4. */
export const plainAddress = (address: string): string => (address.startsWith("::ffff:") ? address.slice(7) : address);

/** `address` as a URL names it: an IPv6 address in brackets. */
export const urlHost = (address: string): string => (address.includes(":") ? "[" + address + "]" : address);

/** The address a request came from (an IPv4 mapped into IPv6 as its IPv4), "" when the runtime does not say. */
export const remoteAddressOf = (req: IncomingMessage): string => {
  const a = req.socket.remoteAddress;
  return typeof a === "string" ? plainAddress(a) : "";
};

/** Whether the process a state file names is alive. */
export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Listen `server` on `host` and `port` (0 picks one); 0 when it could not listen. */
export const listenOn = (server: Server, port: number, host: string): Promise<number> =>
  new Promise((resolve) => {
    let settled = false;
    const done = (p: number): void => {
      if (settled) return;
      settled = true;
      resolve(p);
    };
    server.on("error", () => done(0));
    server.listen(port, host, () => {
      const address = server.address();
      done(address !== null && typeof address === "object" ? address.port : 0);
    });
  });

/** Write a state file, its folder and file readable by the user alone. */
export const writeStateFile = (file: string, text: string): void => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeAtomic(file, text);
  chmodSync(file, 0o600);
};
