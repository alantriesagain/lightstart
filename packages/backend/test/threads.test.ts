// node-only
/// <reference lib="dom" />
/**
 * @file Two backends on one SQLite file: an ETag follows a sibling's write, a
 * code requested on one verifies on the other, a commit broadcasts to the
 * other's live hub, and `serveThreads` answers from both workers.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { bodyOf, connect, request } from "@lightstart/server/memory";
import { serveThreads } from "@lightstart/server/node";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";

import { openBackend } from "./threads-fixtures.ts";

import type { App } from "@lightstart/server";
import type { Row } from "../index.ts";

interface Answer {
  status: number;
  body: string;
  headers: { get(name: string): string | null };
}

const call = async (app: App, method: string, path: string, options: { token?: string | null; body?: unknown; headers?: Record<string, string> } = {}): Promise<Answer> => {
  const init: { headers: Record<string, string>; body?: string } = { headers: { ...(options.headers ?? {}) } };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
    init.headers["content-type"] = "application/json";
  }
  if (options.token !== undefined && options.token !== null) init.headers["authorization"] = `Bearer ${options.token}`;
  const reply = await request(app, method, path, init);
  return { status: reply.status, body: await bodyOf(reply), headers: reply.headers };
};

const codeOf = (text: string): string => {
  const match = /\b(\d{6})\b/.exec(text);
  if (match === null) throw new Error("no code in the mail");
  return match[1] as string;
};

const waitFor = async (check: () => boolean, timeout = 3000): Promise<void> => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error("timed out waiting for the condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const file = (): { dir: string; path: string } => {
  const dir = mkdtempSync(join(tmpdir(), "light-backend-threads-"));
  return { dir, path: join(dir, "app.db") };
};

const main = async (): Promise<void> => {
  {
    const { dir, path } = file();
    const a = await openBackend(path);
    const b = await openBackend(path);
    try {
      const first = await call(b.app, "GET", "/db/v/note");
      eqn("a sibling reads the view", first.status, 200);
      const before = first.headers.get("etag");
      eqn("a write on A succeeds", (await call(a.app, "POST", "/db/p/note.add", { body: { title: "One" } })).status, 200);
      const second = await call(b.app, "GET", "/db/v/note");
      ok("B's ETag changed after A's write", second.headers.get("etag") !== before);
      const after = second.headers.get("etag");
      const unchanged = await call(b.app, "GET", "/db/v/note", { headers: { "if-none-match": after ?? "" } });
      eqn("B answers 304 for its new tag", unchanged.status, 304);
      eq("with that tag", unchanged.headers.get("etag") ?? "", after ?? "");
    } finally {
      await a.close();
      await b.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  {
    const { dir, path } = file();
    let sent = "";
    const a = await openBackend(path, { send: (message) => void (sent = message.text) });
    const b = await openBackend(path);
    try {
      const asked = await call(a.app, "POST", "/api/auth/otp", { body: { email: "two@example.com" } });
      eqn("A mails a code", asked.status, 200);
      const verified = await call(b.app, "POST", "/api/auth/verify", { body: { email: "two@example.com", code: codeOf(sent) } });
      eqn("B verifies the same code", verified.status, 200);
      const token = (JSON.parse(verified.body) as { token: string }).token;
      eqn("A accepts B's session", (await call(a.app, "GET", "/api/auth/me", { token })).status, 200);
    } finally {
      await a.close();
      await b.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  {
    const { dir, path } = file();
    const a = await openBackend(path);
    const b = await openBackend(path);
    const client = await connect(b.app, "/db/live");
    try {
      client.send(JSON.stringify({ type: "subscribe", view: "note", params: {} }));
      await waitFor(() => client.received.length >= 1);
      eqn("B hears the current view", (JSON.parse(client.received[0] ?? "{}") as { data?: unknown[] }).data?.length ?? -1, 0);
      eqn("A writes", (await call(a.app, "POST", "/db/p/note.add", { body: { title: "From A" } })).status, 200);
      await waitFor(() => client.received.length > 1);
      eq("B hears A's commit", ((JSON.parse(client.received[1] ?? "{}") as { data?: Row[] }).data?.[0]?.["title"]) as string, "From A");
      client.close();
    } finally {
      client.close();
      await a.close();
      await b.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  {
    const { dir, path } = file();
    const prepared = await openBackend(path);
    await prepared.close();
    const port = await freePort();
    process.env["LIGHT_BACKEND_SQLITE_PATH"] = path;
    const handle = await serveThreads({ port, threads: 2, spawn: () => new Worker(new URL("./threads-worker.ts", import.meta.url), { workerData: { port } }) });
    try {
      const base = `http://127.0.0.1:${String(port)}`;
      const seen = new Set<number>();
      for (let index = 0; index < 20; index++) {
        const answer = await get(`${base}/thread`);
        if (answer.status === 200) seen.add((JSON.parse(answer.body) as { thread: number }).thread);
      }
      eq("both workers answered", JSON.stringify([...seen].sort()), JSON.stringify([1, 2]));

      const socket = new WebSocket(`ws://127.0.0.1:${String(port)}/db/live`);
      const received: Array<{ data?: Row[] }> = [];
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", () => reject(new Error("socket failed")), { once: true });
      });
      socket.addEventListener("message", (event) => received.push(JSON.parse(String(event.data)) as { data?: Row[] }));
      socket.send(JSON.stringify({ type: "subscribe", view: "note", params: {} }));
      await waitFor(() => received.length === 1);

      const added = await jsonResponse(await fetch(`${base}/db/p/note.add`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "One" }) }));
      eqn("a worker answers a write", added.status, 200);
      await waitFor(() => received.length > 1);
      eqn("and the live socket hears it", received[1]?.data?.length ?? -1, 1);

      let etag: string | null = null;
      for (let index = 0; index < 12; index++) {
        const view = await jsonResponse(await fetch(`${base}/db/v/note`));
        eqn("a view answers", view.status, 200);
        eqn("with one row", (JSON.parse(view.body) as Row[]).length, 1);
        if (etag === null) etag = view.etag;
        else eq("every worker answers one ETag", view.etag ?? "", etag ?? "");
      }
      const fresh = await fetch(`${base}/db/v/note`, { headers: { "if-none-match": etag ?? "" } });
      eqn("and 304 for it", fresh.status, 304);
      socket.close();
    } finally {
      delete process.env["LIGHT_BACKEND_SQLITE_PATH"];
      await handle.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  done();
};

const get = (url: string): Promise<{ status: number; body: string; etag: string | null }> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(url, { agent: false, headers: { connection: "close" } }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        body += chunk;
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body, etag: response.headers.etag ?? null }));
    });
    req.once("error", reject);
    req.end();
  });

const jsonResponse = async (response: Response): Promise<{ status: number; body: string; etag: string | null }> => ({ status: response.status, body: await response.text(), etag: response.headers.get("etag") });

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

await main();
