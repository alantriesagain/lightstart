# Working on @lightstart/blueprint

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | The public entry: the merge, validation, load, Markdown, inspect, build, define, text, scene, layout, SVG, icon, views and render exports, and all model types |
| `types.ts` | The contract: the config, part, source and input types, the merged `Blueprint` records and `Finding` |
| `define.ts` | `defineBlueprint`, `part`, `defineSource`: identity functions that exist for types |
| `merge.ts` | `mergeParts`: ids, defaults, part `parent`, `annotate`, parent tree, depth-first order, status inheritance, link and flow defaults, machine states, milestone order, notes, deterministic output |
| `validate.ts` | `validateBlueprint`, `RULES`: the model rules over a merged blueprint, pure and without disk |
| `load.ts` | `projectRoot`, `blueprintsDir`, `loadBlueprint`: the config, sources before parts, the small glob, notes, fresh imports, merge then validate |
| `markdown.ts` | `modelMarkdown`: `blueprints/MODEL.md` as deterministic Markdown |
| `inspect.ts` | `inspectNode`: one node with its tree path and every record that touches it |
| `text.ts` | `measure`, `wrap`, `ellipsize`, `FONT_FAMILY`, `MONO_FAMILY`: Arial glyph widths with a system-font margin, the monospace advance, wrapping and ellipsis; pure |
| `scene.ts` | `mapScene`, `mapViews`, `mapViewId`, `CARD`: one map level's members, frame focus, neighbours, edges rolled up and merged both ways, context and reversed flags, aggregated labels; pure |
| `layout.ts` | `layoutMap`: places a level with elkjs (layered, deterministic, packed when most members are unconnected), answers absolute boxes, routes and label boxes; async |
| `svg.ts` | `renderMapSvg`, `KIND_ICONS`: a placed level as a standalone SVG in the light or dark palette, with header or bare; pure |
| `icons.ts` | `lucideIcon`: reads `@iconify-json/lucide/icons.json` once lazily through `createRequire`, resolves aliases and answers an icon body; node-only |
| `views.ts` | `renderViews`: renders each level to light, dark and bare SVGs in `mapViews` order, one after another; node-only |
| `render.ts` | `planRenders`, `renderPlan`: plans PNGs from the built SVGs (`blueprints/renders/<id>.png`) and renders them through `chromiumFrom` from `@lightstart/design` at device scale factor 2; node-only |
| `build.ts` | `buildBlueprint`: load, refuse to write on an error, write `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, every view's SVGs, remove stale `*.svg`, report counts |
| `cli/commands/blueprint.ts` | `light blueprint`: build and print the summary and findings |
| `cli/commands/blueprint/build.ts` | `light blueprint:build` |
| `cli/commands/blueprint/check.ts` | `light blueprint:check [--json] [--rules a,b]` |
| `cli/commands/blueprint/inspect.ts` | `light blueprint:inspect <id>` |
| `cli/commands/blueprint/render.ts` | `light blueprint:render [view...] [--theme light|dark]` |
| `test/` | Plain scripts on `@lightstart/test/assert.ts`; tests that touch the disk, read elkjs or render start with `// node-only` |

## Rules the sources keep

- `types.ts` is the contract: a part writes `PartInput`, a merge answers `Blueprint`, and `blueprint.json` is a `Blueprint` with no dates or randomness. A change to a field updates `types.ts`, `merge.ts`, `validate.ts`, `markdown.ts`, `inspect.ts` and the README together.
- `merge.ts`, `validate.ts`, `markdown.ts`, `inspect.ts`, `text.ts`, `scene.ts` and `svg.ts` are pure: no `node:` imports. `layout.ts` uses elkjs (`EPL-2.0 OR GPL-3.0-or-later`) and is deterministic for the same scene; only `load.ts`, `build.ts`, `icons.ts`, `views.ts` and `render.ts` touch the disk or node modules.
- Every id matches `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/`. A duplicate id is an error naming both origins and the first definition wins. A node with an unknown parent or a parent cycle is reported and treated as a root.
- A part's `parent` fills only nodes that name none. Annotations apply after all nodes are defined; scalar details replace, `source`, `tags` and `zone` append without duplicates, and the annotating origin is recorded in `annotatedBy`.
- Node status is its own, else an inherited `next`, `decided`, `later` or `retired` from its parent, else `built`, resolved top-down. Link and flow statuses default to the highest-ranked status they touch; the rank is `built` 0, `building` 1, `decided` 2, `next` 3, `later` 4, `retired` 5.
- Flow participants are node ids in order of first appearance, walking messages (`from` then `to`), notes (`over`) and frames' `steps` or `branches[].steps` depth-first. A step is a message when it has `text`, a note when it has `note`, a frame when it has `frame`.
- Every finding carries `at` (the project-relative origin file with forward slashes) and `id` when it is about a record. `RULES` lists every rule name and its severity. An error stops a build from writing; warnings only report.
- `loadBlueprint` imports every module through `pathToFileURL(path).href + "?t=..."` so a rerun in the same process sees an edited part. Sources run in config order before the parts. A part or source that fails to import is a `load` error and the rest continue. Parts are sorted paths matched by the configured globs relative to `blueprints/`.
- `buildBlueprint` writes nothing when there is no blueprint or any error; otherwise it writes `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, each map level as `blueprints/site/svg/<id>.light.svg`, `blueprints/site/svg/<id>.dark.svg` and `blueprints/site/views/<id>.svg`, removes stale `*.svg` files in those two folders and only those, and answers the project-relative paths and counts including `views`.
- A map level shows the focus node's children as cards, the focus as a frame, outside nodes they talk to as neighbours, links rolled up to the cards they reach and merged both ways, context edges unlabelled, and packed levels when most members have no link to each other. `mapViews` lists `map` then `map.<id>` for every node with children in tree order; `mapScene` answers null for an unknown node or a leaf.
- `blueprint:render` builds first, refuses an unknown view id listing valid ids, plans each view's PNG from the built SVG's width and height (`planRenders`), and screenshots at device scale factor 2 through Playwright found by `chromiumFrom` (`renderPlan`), writing `blueprints/renders/<id>.png`. Tests that read the disk, use elkjs or render outside a browser environment are `// node-only`; render tests never launch a browser.
- Every command works on `projectRoot(ctx.projectDir)`, the nearest folder holding a `package.json`. `blueprint:check` writes nothing; `blueprint:inspect` answers 1 with up to five close ids for an unknown id.
- The package is node-only. Tests are plain scripts on `@lightstart/test/assert.ts`, never `node:test` or `assert.deepEqual`; a test that touches the disk starts with `// node-only`; typed fallback arrays (`const xs: string[] = c ? a : []`).
- Comments are a JSDoc module header and JSDoc on exported symbols, nothing else.
- TypeScript with erasable syntax only; the package ships its sources and needs no build step.

## Gates

From the repository root:

```bash
node packages/cli/bin/light.js typecheck @lightstart/blueprint
npx eslint packages/blueprint
node packages/cli/bin/light.js test @lightstart/blueprint
```

`light test` also runs the pure tests natively through the compiler; a pure test that fails only in the native run gets `// node-only` as its first line and is named in the change.
