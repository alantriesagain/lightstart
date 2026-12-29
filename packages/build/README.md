# @lightstart/build

The production build behind `light build`: it reads a page, bundles its module scripts and stylesheets with esbuild through the page's importmap, copies `public/`, rewrites the page to the hashed outputs, and keeps each build in its own folder.

```bash
light build                       # the working directory into .deployed
light build examples/tasks-web --no-minify
light build --page app.html --out dist --keep 3
light build --out ../other-site --flat
```

`light build [dir] [--page <file>] [--out <dir>] [--no-minify] [--keep <n>] [--flat]`.

## Options

| Option | Default | What |
|---|---|---|
| `dir` | the working directory | The app folder |
| `--page` | `index.html` | The page to build, relative to the app folder |
| `--out` | `.deployed` | The output folder, relative to the app folder |
| `--no-minify` | minified | Keep the bundles readable |
| `--keep` | `5` | How many builds to keep; at least 1 |
| `--flat` | off | Write the build directly into the output folder, replacing its contents; no `builds/`, `current` or pruning |

The programmatic `BuildOptions` also takes `flat`, which writes the build directly into `outDir` (see [Output layout](#output-layout)), `base`, the path the built site is deployed under (`""` at the root): the files stay at the build folder's root, while every root-relative `href` and `src` in the page carries the base, and `hosting`, whether the site is published on a static host (`true` when absent). `light build` gets `base` from the app's `defineApp` extension.

The programmatic `build(options)` takes the same as `BuildOptions`, plus `steps`, extra steps inserted before `write`, `mode` (default `"spa"`) and `data` (a `Map` the steps share), and `log`, a `(message) => void` a step may write through. It answers a `BuildReport`: the id, the build folder, the files with their sizes, and the elapsed milliseconds. The command prints each file and the total, and answers exit code 1 on a failed build.

## Extending light build

A package the project declares extends the command with `cli/extend/build.ts`, default-exporting `defineExtension("build", { args?, setup })`. Its `args` join the command's schema and help; `setup(ctx, args, api)` runs after the options are read and before the build runs.

| `api` field | What |
|---|---|
| `steps` | The ordered step list; `add`, `before`, `after`, `replace`, `remove` and `names` |
| `options` | The resolved options (`root`, `page`, `outDir`, `minify`, `keep`, `flat`, `base`, `hosting`), writable during setup; a step reads the value when it runs, so another extension may change it after setup |
| `mode` | A string the steps read; `"spa"` until an extension sets it |
| `data` | A `Map<string, unknown>` shared by the steps of one build; seed it during setup |

| Method | What |
|---|---|
| `add(step)` | Insert before `write` |
| `before(name, step)` | Insert just before the named step |
| `after(name, step)` | Insert just after the named step |
| `replace(name, step)` | Replace the named step in place |
| `remove(name)` | Drop the named step |
| `names()` | Every step name, in order |

The built-in steps are `page`, `modules`, `stylesheets`, `public`, `html` and `write`. An unknown name passed to `before`, `after`, `replace` or `remove` throws with the names it knows. A framework with its own pipeline removes the built-ins it does not use and adds its own; its step gets the same `BuildContext`, so it reads `ctx.mode` and `ctx.data` and writes files to `ctx.outputs`.

```ts
import { defineExtension } from "@lightstart/cli";

export default defineExtension("build", {
  args: { ssg: { flag: true, description: "Render the pages ahead of time" } },
  setup(_ctx, { ssg }, api) {
    if (!ssg) return;
    api.mode = "ssg";
    api.steps.remove("html");
    api.steps.after("modules", {
      name: "render",
      run(ctx) {
        ctx.outputs.set("mode.txt", ctx.mode);
      },
    });
  },
});
```

The report and the `write` step do not change: an extension's steps run before anything is written, and the build folder, `current` and pruning stay as below. A static-host extension reads `api.options.hosting` when its step runs: `false` tells it to omit the hosting files it would add (`404.html`, `robots.txt`, `sitemap.xml`, `_headers` for `@lightstart/app`), while leaving the rest of its step (such as recording the app's routes for prerendering) in place.

## Steps

A build is a list of named steps over one `BuildContext`:

| Step | What |
|---|---|
| `page` | Read the page and scan its importmap, module scripts and stylesheets |
| `modules` | Bundle the module scripts and put their outputs in the context |
| `stylesheets` | Bundle each linked stylesheet and its assets |
| `public` | Copy `public/` as it is |
| `html` | Write the page with the bundles and stylesheet URLs |
| extra steps | Every `options.steps` entry, in order |
| `write` | Write the outputs, point `current` at the build, prune old builds |

A package adds a step through `options.steps`: `{ name, run(ctx) }`. Extra steps run after the page is rewritten in memory and before anything is written, so they can add files to `ctx.outputs` or change `ctx.moduleOutputs` and `ctx.styleOutputs`. An extension gets the same list through `api.steps.add`, or inserts, replaces and removes a named step with the rest of the step-list methods.

## Output layout

Every build is written to `<root>/<outDir>/builds/<id>/`. The id is `YYYYMMDD-HHMMSS` from the moment of the build, with `-2`, `-3`, … appended when that id already exists. `<outDir>/current` is a symbolic link to `builds/<id>`, replaced by each new build.

The newest `keep` builds are kept (5 by default, never fewer than one); the rest are removed oldest first. `getBuilds(outDir)` lists the ids newest first, `cleanupOldBuilds(outDir, keep)` prunes, and `updateCurrent(outDir, id)` moves the link.

With `flat` (or `--flat`), the build is written directly into `<root>/<outDir>/` instead. That folder's previous contents are removed first, then the outputs are written at its top; there is no `builds/`, no `current` link and no pruning, and `keep` is ignored. The report's build folder is `<root>/<outDir>`. An absolute `outDir` is accepted, so a build can land in a sibling project's folder. A flat folder that is the app root, a parent of it, or the filesystem root is refused with an error and nothing is removed.

## What is bundled

The page's module scripts, external and inline, are entries in one esbuild build: the inline ones become virtual entries. The build is ESM with splitting, `es2022`, content-hashed file names, and minification on unless `--no-minify`. Assets reached by a loader (images, icons, fonts) are emitted as hashed files, and each linked stylesheet is bundled with its `@import`s inlined and its `url()` assets emitted.

A bare specifier is resolved through the page's importmap before esbuild sees it: an exact key first, then the longest trailing-slash prefix key, to a path relative to the page, or under the app's root for a target that starts with `/`. A target that is remote (`//…` or another scheme) is not a local path and is left to esbuild, as is a specifier the map does not name. `@lightstart/build` exports `parseImportMap` and `resolveSpecifier` for that resolver.

## The HTML rewrite

`parsePage` scans a page's importmap script, its module scripts (external and inline) and its stylesheet links, keeping the ranges of each. `renderPage`:

- removes every importmap script;
- replaces each module script with `<script type="module" src="...">` pointing at its hashed bundle, the inline script's code included;
- rewrites each stylesheet link's `href` to its hashed output;
- leaves the rest of the page byte for byte as it was, unless `base` is set: then every root-relative `href` and `src` gets the base before it.

`public/` is copied after the bundles are collected, and an output the bundles already wrote is not overwritten. A symbolic link in it is followed: a linked folder ships its files under the link's name (an app links a package's assets in rather than copying them), a link back into a folder being copied and a dangling link are skipped.

## Node-only

The build is node-only: it bundles with esbuild, a native node module, and it reads and writes the disk. Its page scanner, importmap resolver, build ids and folder layout are pure functions, but the package as a whole has no browser or native entry.

[`benchmarks/build/`](../../benchmarks/build/README.md) measures it. `node packages/build/test/browser-smoke.ts` builds `examples/tasks-web` and checks its rendering in Chromium.
