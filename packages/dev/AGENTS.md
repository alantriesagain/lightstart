# Working on @lightstart/dev

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | The public entry: port rules, importmap, rewrite, shell, pipeline and the hook payload types |
| `config.ts` | `DEFAULT_PORT`, `MAX_PORT_ATTEMPTS`, `portOf`, `resolvePort` |
| `importmap.ts` | `packageImports`, `importMapFor`, `declaredPackages`, `isLightPackage`, `mergeImportMaps`, `importmapFromHtml` |
| `rewrite.ts` | `resolveSpecifier`, `rewriteSpecifiers` |
| `shell.ts` | `renderShell`, `RELOAD_CLIENT` |
| `pipeline.ts` | `createPipeline`: the request order, extension apps and file roots, the shell, `.js` to `.ts`/`.tsx` probing |
| `extension.ts` | `ServeExtension` (its base paths and redirects) and the base-path wrapper: the api `light serve` opens to extensions |
| `types.ts` | `RouteContext`, `RouteFactory`, `ModuleTransform` |
| `hooks.ts` | `serve:before`, `serve:after` and `serve:file-changed`, added to `Hooks` by declaration merging, and `serve` added to `Extensions` |
| `node/` | The disk importmap, `LiveImportMap` (the map kept as the project is now), type stripping, `startServer`, the build preview, the websockets, the watcher, the pidfile, the tunnel, the browser and what runs after listening |
| `cli/commands/serve.ts` | `light serve`: the flags, then `startServer`, which opens the command to extensions |
| `native/serve.ts` | The native entry: serves a folder without TypeScript |
| `test/` | Plain scripts on `@lightstart/test/assert.ts`; `test/fixtures/project` has a package, a page and TypeScript modules |

## Rules the sources keep

- The public entry holds the port rules, the importmap, the rewriter, the shell and the pipeline. The node-specific pieces (the disk importmap, type stripping, the watcher, the upgrades and the build preview) stay in `node/`; the pipeline serves the project through `@lightstart/server/static`, reads its `index.html` with `node:fs`, and takes its transform injected.
- The transform is injected into the pipeline, so the shell, the importmap and the rewriter stay plain functions a caller can test without a server.
- Port precedence is the flag, then `light.dev.port`, then `PORT`, then 3000; a value that is not a port falls through; `0` is a port. The server tries the next port on `EADDRINUSE`, up to `MAX_PORT_ATTEMPTS`.
- The importmap is built from the project and the packages it declares, root first; a package declaring a `light` field has its own dependencies followed, resolved from its folder and recursively through other light packages, while a plain package's dependencies are not followed. The first package to name a specifier wins (the project's own version), and a later different target is logged with both names. The page's own map is merged on top and wins. `exports` is read as node reads it, for a page: conditions in the package's order, a pattern ending in its star as a trailing-slash entry; `packages/light/test/serve.js` reads it the same way, so change both. The map is one object for the server's life: `LiveImportMap` rewrites the entries it built itself and leaves an extension's. A workspace package linked into `node_modules` is served from its real path when that path is inside the project, so a module has one URL.
- The pipeline order is route apps, the reload client, files, files under `public/` at the root, the shell for `/` and extensionless paths, then a 404 for a missing asset. Route, reload, file and shell replies are `no-store`. A `.js` request probes `.ts` and `.tsx`; only modules are transformed and a `.d.ts` is left as it is.
- The watcher ignores `node_modules`, `.git` and `.deployed`, debounces per path for 50 ms, broadcasts to the reload clients and then dispatches `serve:file-changed`.
- A non-ephemeral server replaces a stale serve for the project before listening, writes `<project>/.light/serve.pid` after listening and clears it at shutdown; it stops the recorded process only when its command line is a `light serve`. An ephemeral server writes no pidfile and watches `LIGHT_PARENT_PID` when set.
- Shutdown stops the tunnel and clears the pidfile before the hook teardowns, then closes the watchers, previews, sockets and server. A tunnel's origin joins `ServeOrigins` only when it answers the whole server.
- Route apps are built once; `pass()` falls through to the next. A websocket upgrade goes to the route apps first, and the rest join the reload set.
- `startServer` builds `ServeExtension` after the project, port and importmap are known, calls `ctx.cli.extend("serve", api)` before the hooks and before listening, and applies what setup changed: the root app, handled apps after route apps and before files, extra roots, the mutable importmap, the page renderer and page file, extra watched folders, base paths, redirects and build previews. A redirect is a route on an outer app before the bases, so `/` can send a based app to `/budget/` without the base-stripped pipeline seeing it again. With no extension everything is unchanged.
- An extension's `api.payload` fields are spread into every serve hook payload. The hook payloads stay interfaces so another package widens them by declaration merging.
- Extension work stays in the core where it compiles statically; `native/serve.ts` and its empty CLI keep the native entry compiling.
- Tests are plain scripts on `@lightstart/test/assert.ts`, not a test framework. A node-only test starts with `// node-only` and is left out of the native and coverage runs.
- Comments are a JSDoc module header and JSDoc on exported symbols, nothing else.
- TypeScript with erasable syntax only; the package ships its sources and needs no build step.

## Contracts others depend on

| Contract | Who relies on it |
|---|---|
| `startServer(ctx, args)` and the `serve` command flags | `light serve`, and the hooks a project contributes under `cli/hooks/` |
| The hook names and payloads (`serve:before`, `serve:after`, `serve:file-changed`) declared on `@lightstart/cli`'s `Hooks`, including `ephemeral` and `origins.tunnel`, and the `serve` extension api on `Extensions` | project hook and extension files, and any package that dispatches or listens to `light serve` |
| `<project>/.light/serve.pid` as `{ pid, port }`, and `light.dev.tunnel` as a hostname or `{ hostname, paths }` | the next `light serve` of the project, and any tool that reads the dev server's tunnel |
| `ServeExtension` and its methods (`app`, `handle`, `root`, `importmap`, `page`, `pageFile`, `watch`, `basePath`, `redirect`, `preview`, `payload`) | extension files under a project's scopes |
| `resolvePort`, `DEFAULT_PORT` and `MAX_PORT_ATTEMPTS` | the serve command's port behavior and the build preview |
| `createPipeline`, `renderShell`, `RELOAD_CLIENT`, `buildImportMap` and `createModuleTransform` | `@lightstart/dev/node`, the native entry, and the pipeline tests |
| `.deployed/current` naming the newest build | `--build`, and `@lightstart/build`, whose output this preview serves |
| `/__light/reload.js` and the `file-changed` websocket message | the shell's reload client and the watcher |

## Gates

From the repository root:

```bash
light test @lightstart/dev       # node and native where the test allows it
light typecheck @lightstart/dev
light check --all
npx eslint packages/dev
node benchmarks/dev/run.js                 # node and native, then the ratios (benchmarks/dev/README.md)
```

The native entry (`packages/dev/native/serve.ts`) is built with `light build packages/dev`.
