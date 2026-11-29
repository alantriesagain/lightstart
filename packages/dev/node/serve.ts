/**
 * @file `light serve`: resolve the project, open the command to extensions, run the hooks, build
 * the pipeline, listen on the first free port, watch and broadcast changes, and take everything
 * down on SIGINT or SIGTERM.
 */
import { readFile, stat } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { dirname, isAbsolute, join, relative, resolve as resolvePath } from "node:path";
import type { CommandContext } from "@lightstart/cli";
import { App, fail, redirect } from "@lightstart/server";
import { serve, type NodeServer } from "@lightstart/server/node";
import { MAX_PORT_ATTEMPTS, resolvePort } from "../config.ts";
import { ServeExtension, withBasePaths } from "../extension.ts";
import type { ServeAfterPayload, ServeBeforePayload, ServeFileChangedPayload } from "../hooks.ts";
import { importmapFromHtml, mergeImportMaps, type ImportMap, type ImportMapLog } from "../importmap.ts";
import { createPipeline } from "../pipeline.ts";
import type { RouteFactory } from "../types.ts";
import { startChecker, type Checker } from "./check.ts";
import { afterListen } from "./after.ts";
import { createDeployedServer, type DeployedServer } from "./deployed.ts";
import { attachSockets } from "./hmr.ts";
import { buildImportMap, devCheckOf, devPortOf, devTunnelOf, readPackageJson } from "./importmap.ts";
import { replaceStaleServe, watchParent } from "./single-instance.ts";
import { createModuleTransform } from "./transform.ts";
import { startWatcher, type Watcher } from "./watch.ts";

/** What `light serve` accepts after its flags are parsed. */
export type ServeArgs = {
  dir?: string;
  port?: string | number;
  host?: string;
  watch?: boolean;
  build?: boolean;
  open?: boolean;
  tunnel?: boolean;
  ephemeral?: boolean;
  check?: boolean;
};

const bindHostFor = (host: string): string => (host === "localhost" ? "127.0.0.1" : host);

const lanAddresses = (): string[] =>
  Object.values(networkInterfaces())
    .flat()
    .filter((info) => info !== undefined && info.family === "IPv4" && !info.internal)
    .map((info) => (info === undefined ? "" : info.address))
    .filter((address) => address !== "");

const resolveProjectDir = async (cwd: string, dir: string | undefined): Promise<string> => {
  if (dir === undefined || dir === "") return cwd;
  const candidate = resolvePath(cwd, dir);
  const found = await stat(candidate).catch(() => null);
  return found !== null && found.isDirectory() ? candidate : cwd;
};

const listenOnFreePort = async (app: App, port: number, host: string): Promise<NodeServer> => {
  for (let i = 0; i < MAX_PORT_ATTEMPTS; i++) {
    try {
      return await serve(app, { port: port + i, host, grace: 1000 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`No free port between ${port} and ${port + MAX_PORT_ATTEMPTS - 1} on ${host}`);
};

const projectImportMap = async (projectDir: string, log?: ImportMapLog): Promise<ImportMap> => {
  const built = buildImportMap(projectDir, log);
  const html = await readFile(join(projectDir, "index.html"), "utf8").catch(() => "");
  return mergeImportMaps(built, importmapFromHtml(html));
};

const routeFactories = async (ctx: CommandContext): Promise<RouteFactory[]> => {
  const out: RouteFactory[] = [];
  for (const route of await ctx.cli.loadRoutes()) if (typeof route === "function") out.push(route as RouteFactory);
  return out;
};

const urlsFor = (port: number, host: string): { local: string; lan: string[] } => {
  const local = `http://${host === "0.0.0.0" || host === "127.0.0.1" ? "localhost" : host}:${port}`;
  return { local, lan: host === "0.0.0.0" ? lanAddresses().map((address) => `http://${address}:${port}`) : [] };
};

const watchedPath = (label: string, path: string): string => (label === "" ? path : label + "/" + path);

/** Start the dev server (or, with `--build`, a build preview) and resolve when it closes. */
export const startServer = async (ctx: CommandContext, args: ServeArgs): Promise<number> => {
  const projectDir = await resolveProjectDir(ctx.cwd, args.dir);
  const pkg = readPackageJson(projectDir);
  const host = bindHostFor(args.host ?? "127.0.0.1");
  const watch = args.watch === true;
  const check = watch && args.check !== false && devCheckOf(pkg);
  const ephemeral = args.ephemeral === true;
  const namedTunnel = devTunnelOf(pkg);
  if (!ephemeral) await replaceStaleServe(projectDir);
  const extension = new ServeExtension(projectDir, await projectImportMap(projectDir, ctx.log));
  await ctx.cli.extend("serve", extension);
  const basePort = resolvePort({ argsPort: args.port, pkgPort: devPortOf(pkg), env: ctx.env, fallback: extension.defaultPortValue() });
  const beforePayload = { ...extension.payload, projectDir, port: basePort, watch, ephemeral } as unknown as ServeBeforePayload;
  const before = await ctx.cli.runHook("serve:before", beforePayload);

  if (args.build === true) {
    const dir = join(projectDir, ".deployed", "current");
    const found = await stat(dir).catch(() => null);
    if (found === null) {
      ctx.log.error(`No build at ${dir}: run light build first`);
      await before.teardown();
      return 1;
    }
    const server = await createDeployedServer({ dir, port: basePort, host });
    const urls = urlsFor(server.port, host);
    ctx.log.log(`Serving the build at ${urls.local}`);
    for (const url of urls.lan) ctx.log.log(`LAN: ${url}`);
    const auxiliary = await afterListen(ctx, {
      projectDir,
      port: server.port,
      local: urls.local,
      ephemeral,
      open: args.open === true,
      tunnel: args.tunnel === true,
      named: namedTunnel,
    });
    const tunnelOrigin = auxiliary.tunnel !== null && auxiliary.tunnel.paths.length === 0 ? auxiliary.tunnel.origin : undefined;
    const after = await ctx.cli.runHook("serve:after", {
      ...extension.payload,
      projectDir,
      port: server.port,
      watch: false,
      ephemeral,
      origins: { local: urls.local, ...(urls.lan[0] === undefined ? {} : { lan: urls.lan[0] }), ...(tunnelOrigin === undefined ? {} : { tunnel: tunnelOrigin }) },
    } as unknown as ServeAfterPayload);
    return await new Promise<number>((resolve: (code: number) => void) => {
      let closing = false;
      const shutdown = async (): Promise<void> => {
        if (closing) return;
        closing = true;
        await auxiliary.stop();
        await after.teardown();
        await before.teardown();
        await server.close();
        resolve(0);
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
      const parent = Number(process.env["LIGHT_PARENT_PID"]);
      if (ephemeral && Number.isInteger(parent) && parent > 0) watchParent(parent, () => void shutdown());
    });
  }

  const importmap = extension.importmap;
  const routes = (await routeFactories(ctx)).map((route): RouteFactory => (context) => route({ ...extension.routeContext, ...context }));
  const pipeline = createPipeline({
    projectDir,
    log: ctx.log,
    cli: ctx.cli,
    routes,
    importmap,
    transform: createModuleTransform(importmap),
    watch,
    extension,
  });
  extension.app.all("/*", async (c) => (await pipeline.handle(c)) ?? fail("Not found: " + c.path, 404));
  const based = withBasePaths(extension.app, extension.basePaths);
  const app = extension.redirects.length === 0 ? based : new App().all("/*", async (c) => (await based.handle(c)) ?? fail("Not found: " + c.path, 404));
  if (app !== based) for (const rule of extension.redirects) app.all(rule.from, (c) => redirect(`${rule.to}${c.search === "" ? "" : `?${c.search}`}`));
  const server = await listenOnFreePort(app, basePort, host);
  const sockets = attachSockets(server.server, pipeline.apps);
  const watchers: Watcher[] = [];
  let checker: Checker | null = null;
  if (watch) {
    if (check) checker = startChecker(projectDir, ctx.log);
    watchers.push(
      startWatcher(projectDir, (event) => {
        sockets.broadcast({ type: "file-changed", path: event.path });
        checker?.schedule(event.path);
        void ctx.cli.runHook("serve:file-changed", { ...extension.payload, path: event.path, type: event.type } as unknown as ServeFileChangedPayload);
      }, ctx.log),
    );
    for (const watched of extension.watches) {
      watchers.push(
        startWatcher(watched.dir, (event) => {
          const path = watchedPath(watched.label, event.path);
          sockets.broadcast({ type: "file-changed", path });
          void ctx.cli.runHook("serve:file-changed", { ...extension.payload, path, type: event.type } as unknown as ServeFileChangedPayload);
        }, ctx.log),
      );
    }
    for (const shell of extension.shells) {
      const file = extension.shellFilePath(shell.file);
      const dir = dirname(file);
      const rel = relative(projectDir, dir);
      const inside = rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
      const segments = rel === "" ? [] : rel.split(/[\\/]/);
      if (inside && !segments.some((segment) => segment === "node_modules" || segment === ".git" || segment === ".deployed")) continue;
      const label = shell.prefix.replace(/^\/+/, "");
      watchers.push(
        startWatcher(dir, (event) => {
          const path = watchedPath(label, event.path);
          sockets.broadcast({ type: "file-changed", path });
          void ctx.cli.runHook("serve:file-changed", { ...extension.payload, path, type: event.type } as unknown as ServeFileChangedPayload);
        }, ctx.log),
      );
    }
  }

  const previews: DeployedServer[] = [];
  for (const port of extension.previews) {
    const dir = join(projectDir, ".deployed", "current");
    const found = await stat(dir).catch(() => null);
    if (found === null) {
      ctx.log.warn(`No build at ${dir}: preview on port ${port} skipped`);
      continue;
    }
    try {
      const preview = await createDeployedServer({ dir, port, host, attempts: 1 });
      previews.push(preview);
      ctx.log.log(`Build preview at ${urlsFor(preview.port, host).local}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
        ctx.log.warn(`Port ${port} is taken: preview skipped`);
        continue;
      }
      throw error;
    }
  }

  const urls = urlsFor(server.port, host);
  ctx.log.log(`Dev server running at ${urls.local}`);
  for (const url of urls.lan) ctx.log.log(`LAN: ${url}`);
  if (watch) ctx.log.log(`Watching ${projectDir} for changes`);

  const auxiliary = await afterListen(ctx, {
    projectDir,
    port: server.port,
    local: urls.local,
    ephemeral,
    open: args.open === true,
    tunnel: args.tunnel === true,
    named: namedTunnel,
  });
  const tunnelOrigin = auxiliary.tunnel !== null && auxiliary.tunnel.paths.length === 0 ? auxiliary.tunnel.origin : undefined;
  const after = await ctx.cli.runHook("serve:after", {
    ...extension.payload,
    projectDir,
    port: server.port,
    watch,
    ephemeral,
    origins: { local: urls.local, ...(urls.lan[0] === undefined ? {} : { lan: urls.lan[0] }), ...(tunnelOrigin === undefined ? {} : { tunnel: tunnelOrigin }) },
  } as unknown as ServeAfterPayload);

  return await new Promise<number>((resolve: (code: number) => void) => {
    let closing = false;
    const shutdown = async (): Promise<void> => {
      if (closing) return;
      closing = true;
      ctx.log.log("Shutting down...");
      await auxiliary.stop();
      await after.teardown();
      await before.teardown();
      checker?.stop();
      for (const watcher of watchers) watcher.close();
      for (const preview of previews) await preview.close();
      sockets.close();
      await server.close();
      resolve(0);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    const parent = Number(process.env["LIGHT_PARENT_PID"]);
    if (ephemeral && Number.isInteger(parent) && parent > 0) watchParent(parent, () => void shutdown());
  });
};
