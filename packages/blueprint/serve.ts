/**
 * @file The explorer's local server for `light blueprint`: serves `blueprints/site/`, rebuilds when
 * a file under `blueprints/` changes, and reloads the open pages through an event stream. A build
 * with errors keeps the last good site and reports. Node-only.
 */
import { existsSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { buildBlueprint } from "./build.ts";
import { blueprintsDir } from "./load.ts";
import type { Finding } from "./types.ts";

/** Where the server listens and what it reports to. */
export type ServeOptions = {
  port?: number;
  host?: string;
  /** Rebuild when a file under `blueprints/` changes; on by default. */
  watch?: boolean;
  /** Called after each rebuild with its findings and whether it wrote. */
  onBuild?: (result: { ok: boolean; findings: Finding[] }) => void;
};

/** A running explorer server. */
export type BlueprintServer = { url: string; port: number; close(): Promise<void> };

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const RELOAD = `<script>new EventSource("__reload").onmessage = () => location.reload();</script>`;

/** Paths under `blueprints/` the build writes, so a change to them never starts a rebuild. */
const generated = (path: string): boolean => /^(site|renders)([\\/]|$)/.test(path) || path === "MODEL.md" || path.endsWith("~");

const listen = (server: Server, port: number, host: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const attempt = (at: number, left: number): void => {
      const fail = (error: NodeJS.ErrnoException): void => {
        server.off("listening", done);
        if (error.code === "EADDRINUSE" && left > 0 && port !== 0) attempt(at + 1, left - 1);
        else reject(error);
      };
      const done = (): void => {
        server.off("error", fail);
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : at);
      };
      server.once("error", fail);
      server.once("listening", done);
      server.listen(at, host);
    };
    attempt(port, 19);
  });

/**
 * Serve a project's built explorer, rebuilding and reloading the open pages as `blueprints/`
 * changes. The site must have been built once.
 *
 * @param projectDir The project folder.
 * @param options The port (the next of 20 when busy, 0 for any), the host, watching and a build report.
 * @returns The server's address and its close.
 */
export const serveBlueprint = async (projectDir: string, options: ServeOptions = {}): Promise<BlueprintServer> => {
  const source = blueprintsDir(projectDir);
  const site = join(source, "site");
  const clients = new Set<ServerResponse>();

  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    if (path === "/__reload") {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      response.write(": connected\n\n");
      clients.add(response);
      request.on("close", () => clients.delete(response));
      return;
    }
    const file = normalize(join(site, path.endsWith("/") ? `${path}index.html` : path));
    if (file !== site && !file.startsWith(site + sep)) {
      response.writeHead(403).end();
      return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    let body: string | Buffer = readFileSync(file);
    if (file.endsWith("index.html")) body = body.toString("utf8").replace("</body>", `${RELOAD}</body>`);
    response.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(body);
  });

  const port = await listen(server, options.port ?? 5190, options.host ?? "127.0.0.1");

  let watcher: FSWatcher | undefined;
  if (options.watch !== false) {
    let timer: NodeJS.Timeout | undefined;
    let running: Promise<void> = Promise.resolve();
    const rebuild = (): void => {
      running = running.then(async () => {
        const result = await buildBlueprint(projectDir);
        options.onBuild?.(result);
        if (result.ok) for (const client of clients) client.write("data: reload\n\n");
      });
    };
    watcher = watch(source, { recursive: true }, (_event, name) => {
      if (!name || generated(String(name))) return;
      clearTimeout(timer);
      timer = setTimeout(rebuild, 150);
    });
  }

  const host = options.host ?? "127.0.0.1";
  return {
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/`,
    port,
    close: () =>
      new Promise((resolve) => {
        watcher?.close();
        for (const client of clients) client.end();
        server.close(() => resolve());
      }),
  };
};

/**
 * Keep a server running until the process is interrupted, then close it.
 *
 * @param server The running server.
 * @returns A promise settled once the server closed.
 */
export const serveUntilSignal = (server: BlueprintServer): Promise<void> =>
  new Promise((resolve) => {
    const stop = (): void => void server.close().then(resolve);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
