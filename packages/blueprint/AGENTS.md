# Working on @lightstart/blueprint

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | The public entry: the merge, validation, load, Markdown, inspect, build, define, text, scene, layout, SVG, icon, views, render, flows, machines, data, guide, readme and template exports, and all model types |
| `types.ts` | The contract: the config, part, source and input types, the merged `Blueprint` records and `Finding` |
| `define.ts` | `defineBlueprint`, `part`, `defineSource`: identity functions that exist for types |
| `merge.ts` | `mergeParts`: ids, defaults, part `parent`, `annotate`, parent tree, depth-first order, status inheritance, link and flow defaults, machine states, milestone order, notes, deterministic output |
| `validate.ts` | `validateBlueprint`, `RULES`: the model rules over a merged blueprint, pure and without disk |
| `load.ts` | `projectRoot`, `blueprintsDir`, `loadBlueprint`: the config, sources before parts, the small glob, notes, fresh imports, merge then validate |
| `sources.ts` | `lightModels`, `lightApp`, `workspace` and their options: built-in sources that read Light models, an app's controllers/views/models and a workspace's packages; node-only |
| `markdown.ts` | `modelMarkdown`: `blueprints/MODEL.md` as deterministic Markdown |
| `inspect.ts` | `inspectNode`: one node with its tree path and every record that touches it |
| `text.ts` | `measure`, `wrap`, `ellipsize`, `FONT_FAMILY`, `MONO_FAMILY`: Arial glyph widths with a system-font margin, the monospace advance, wrapping and ellipsis; pure |
| `flow.ts` | `flowDeepest`, `flowViewId`, `layoutFlow`, `renderFlowSvg`: a flow as a sequence diagram at a chosen depth, folding participants and internal messages, keeping written step numbers, fitting labels between lanes and enclosing and nesting frames; pure |
| `machine.ts` | `machineViewId`, `layoutMachine`, `transitionText`, `transitionLabel`, `renderMachineSvg`: a state machine placed with elkjs (unknown transition ends left out, start dot left of the initial state, states not overlapping), short transition labels, final-state rings; node-only |
| `layers.ts` | `layerIndex`, `layerMembers`, `layerMemberOf`, `outwardLinks`, `layoutLayers`, `renderLayersSvg`: architecture rings from the core outward, hexagonal sides, outward links and crossings, the members' badges and inward text; pure |
| `data.ts` | `dataViewId`, `dataViews`, `layoutData`, `renderDataSvg`, `End`: data views with entities as tables, `ref` relations merged both ways with crow's-foot ends, outside entities as compact tables, placed with elkjs; node-only |
| `scene.ts` | `mapScene`, `mapViews`, `mapViewId`, `CARD`: one map level's members, frame focus, neighbours, edges rolled up and merged both ways, context and reversed flags, aggregated labels; pure |
| `layout.ts` | `layoutMap`: places a level with elkjs (layered, deterministic, packed when most members are unconnected), answers absolute boxes, routes and label boxes; async |
| `svg.ts` | `renderMapSvg`, `KIND_ICONS`: a placed level as a standalone SVG in the light or dark palette, with header or bare; pure |
| `icons.ts` | `lucideIcon`: reads `@iconify-json/lucide/icons.json` once lazily through `createRequire`, resolves aliases and answers an icon body; node-only |
| `views.ts` | `renderViews`: renders each level to light, dark and bare SVGs in `mapViews` order, one after another; node-only |
| `render.ts` | `planRenders`, `renderPlan`: plans PNGs from the built SVGs (`blueprints/renders/<id>.png`) and renders them through `chromiumFrom` from `@lightstart/design` at device scale factor 2; node-only |
| `readme.ts` | `README_START`, `README_END`, `readmeBlock`, `placeBlock`, `writeReadme`: the `<picture>` block in a project README between `light:blueprint-readme` markers, relative board paths and an optional explorer link; node-only |
| `guide.ts` | `GUIDE_START`, `GUIDE_END`, `SKILL_SOURCE`, `refreshGuide`, `refreshSkill`, `writeGuide`, `writeSkill`: the guide and skill written into a project, replacing only between the guide markers and only a skill copy carrying the source line, keeping an owner's file or symbolic link; node-only |
| `guide/AGENTS.md` | The guide template written to `blueprints/AGENTS.md`; it names only files, commands and rules that exist |
| `skills/software-blueprint.md` | The skill template written to `.claude/skills/software-blueprint/SKILL.md` |
| `new.ts` | `templateNames`, `copyTemplate`: lists `templates/` and copies one verbatim into a project's `blueprints/`, refusing an existing `blueprint.ts` or `blueprint.js` unless `force`; node-only |
| `templates/` | The `blank`, `light-app` and `workspace` starter `blueprints/` folders, copied verbatim and kept passing `light blueprint:check` with no findings |
| `build.ts` | `buildBlueprint`: load, refuse to write on an error, write `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, every view's SVGs and the explorer, remove stale `*.svg`, report counts |
| `site.ts` | `siteIcons`, `writeExplorer`, `EXPLORER_FILES`: the Lucide icons the model and explorer name, and the bundled explorer's `index.html`, `explorer.css`, non-empty `explorer.js` and `icons.json` beside the site; node-only |
| `serve.ts` | `serveBlueprint`, `serveUntilSignal`, `ServeOptions`, `BlueprintServer`: serves `blueprints/site/`, rebuilds 150 ms after a source change (ignoring `site/`, `renders/`, `MODEL.md`), keeps the last good site on error, injects the `/__reload` event stream into served HTML only, takes the next of 20 ports when busy and 0 for any; node-only |
| `explorer/index.html` | The explorer page: stylesheet, module script and a `noscript` fallback |
| `explorer/style.css` | The explorer's light and dark theme, shell, pages, map canvas, inspector and search styles |
| `explorer/main.ts` | Boot: loads `blueprint.json` and `icons.json`, sets up the theme, shell, routing and keyboard, and draws the bar, sidebar, page and inspector on each state change |
| `explorer/state.ts` | The explorer's state and hash routes, `app`, `subscribe`/`changed`, `parseHash`/`formatHash`, `go`/`setRoute`, `node`, `pathOf`, `descendants`, `routeTo`, lenses and status labels |
| `explorer/dom.ts` | `h`, `append`, `replace` element helpers and `markdown`, rendering notes through `@lightstart/markdown` to elements, never raw HTML |
| `explorer/icons.ts` | `UI_ICONS` and `icon`: draws a relative SVG icon from `icons.json` |
| `explorer/canvas.ts` | `createCanvas`: the pan, wheel and pinch zoom canvas, fit no smaller than 0.5, animated zoom into a box and pointer-drag tracking |
| `explorer/map.ts` | The map page: fetch and mount bare boards, light links on hover, select cards and edges, zoom into cards or out to levels, neighbour double-click, and `up` |
| `explorer/inspector.ts` | The inspector for a selected node (kind, status, path, tech, notes, inside, fields, talks to/used by, flows, lifecycle, decisions, milestone, zones, source, tags) or a selected edge (the links rolled into it) |
| `explorer/pages.ts` | The overview, decisions and roadmap pages |
| `explorer/flows.ts` | The flows and lifecycles pages: lists, a flow drawn live at a chosen depth with its steps in order, prebuilt lifecycle/data boards and their panels |
| `explorer/tours.ts` | `tourTarget`, `tourCard`, `toursSection`: the page a tour step shows (flow, machine, focus, highlight or top map), the tour card and the overview's tour list |
| `explorer/layers.ts` | The layers page: the rings board, outward links lit on hover or by toggle, member selection, and the side panel of rings and outward links |
| `explorer/nav.ts` | `outline` in the sidebar and `openSearch` over nodes, decisions and milestones (`/` or ⌘K) |
| `cli/commands/blueprint.ts` | `light blueprint [--build] [--port n] [--host h]`: build and print the summary and findings, then serve the explorer unless `--build` |
| `cli/commands/blueprint/build.ts` | `light blueprint:build` |
| `cli/commands/blueprint/check.ts` | `light blueprint:check [--json] [--rules a,b]` |
| `cli/commands/blueprint/inspect.ts` | `light blueprint:inspect <id>` |
| `cli/commands/blueprint/render.ts` | `light blueprint:render [view...] [--theme light|dark]` |
| `cli/commands/blueprint/readme.ts` | `light blueprint:readme [view] [--file README.md] [--url <explorer url>]` |
| `cli/commands/blueprint/new.ts` | `light blueprint:new [template] [--force]`: copy a template, write the guide and skill, print the next command |
| `cli/hooks/serve.after.ts` | `serve:after`: when the project has a blueprint, build it and serve its explorer beside `light serve`, skipping ephemeral servers and reporting errors instead of serving |
| `test/` | Plain scripts on `@lightstart/test/assert.ts`; tests that touch the disk, read elkjs or render start with `// node-only` |

## Rules the sources keep

- `types.ts` is the contract: a part writes `PartInput`, a merge answers `Blueprint`, and `blueprint.json` is a `Blueprint` with no dates or randomness. A change to a field updates `types.ts`, `merge.ts`, `validate.ts`, `markdown.ts`, `inspect.ts` and the README together.
- `merge.ts`, `validate.ts`, `markdown.ts`, `inspect.ts`, `text.ts`, `scene.ts` and `svg.ts` are pure: no `node:` imports. `layout.ts` uses elkjs (`EPL-2.0 OR GPL-3.0-or-later`) and is deterministic for the same scene; only `load.ts`, `build.ts`, `icons.ts`, `views.ts`, `render.ts`, `site.ts` and `serve.ts` touch the disk or node modules.
- Every id matches `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/`. A duplicate id is an error naming both origins and the first definition wins. A node with an unknown parent or a parent cycle is reported and treated as a root.
- A part's `parent` fills only nodes that name none. Annotations apply after all nodes are defined; scalar details replace, `source`, `tags` and `zone` append without duplicates, and the annotating origin is recorded in `annotatedBy`.
- Node status is its own, else an inherited `next`, `decided`, `later` or `retired` from its parent, else `built`, resolved top-down. Link and flow statuses default to the highest-ranked status they touch; the rank is `built` 0, `building` 1, `decided` 2, `next` 3, `later` 4, `retired` 5.
- Flow participants are node ids in order of first appearance, walking messages (`from` then `to`), notes (`over`) and frames' `steps` or `branches[].steps` depth-first. A step is a message when it has `text`, a note when it has `note`, a frame when it has `frame`.
- Every finding carries `at` (the project-relative origin file with forward slashes) and `id` when it is about a record. `RULES` lists every rule name and its severity. An error stops a build from writing; warnings only report.
- `loadBlueprint` imports every module through `pathToFileURL(path).href + "?t=..."` so a rerun in the same process sees an edited part. Sources run in config order before the parts. A part or source that fails to import is a `load` error and the rest continue. Parts are sorted paths matched by the configured globs relative to `blueprints/`.
- `sources.ts` reads models by importing each module with a fresh URL and reading the default export's `.name` and `.schema` (skipping broken modules with one `console.warn` prefixed `[@lightstart/blueprint]`). `lightApp` parses static imports with a regex, ignoring `import type`/`export type` and type-only clauses, and dedupes links to one per pair. Every source answers nodes and links in deterministic order (nodes by id, links by from then to), uses project-relative forward-slash `source` paths, and sanitizes file-derived ids to `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/`.
- `buildBlueprint` writes nothing when there is no blueprint or any error; otherwise it writes `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, each map level as `blueprints/site/svg/<id>.light.svg`, `blueprints/site/svg/<id>.dark.svg` and `blueprints/site/views/<id>.svg`, the explorer's `index.html`, `explorer.css`, `explorer.js` and `icons.json`, removes stale `*.svg` files in those two folders and only those, and answers the project-relative paths and counts including `views`.
- The explorer is plain TypeScript with no framework, bundled by esbuild at build time from `explorer/main.ts`; `explorer.js` is non-empty and carries no `</script>` text. `siteIcons` includes every `KIND_ICONS` value, every `UI_ICONS` value and each node's `icon`, and leaves out a name Lucide does not have.
- The explorer reads only relative URLs (`blueprint.json`, `icons.json`, `views/<id>.svg`) so the site works under any base, and all routes live in the hash.
- Notes render through `@lightstart/markdown` to elements, never `innerHTML` of model text; the boards' SVG is the build's own output and is inlined.
- The explorer imports `scene.ts` (`mapScene`, `mapViewId`) to know which links an edge rolls up and which view a level names, so the explorer and the boards agree.
- `serve.ts` injects the reload script only when serving, never into the files on disk: `/` answers the page with the reload script before `</body>` while the built file has none; a traversal path answers 403 or 404, never a file outside `blueprints/site/`, and a missing file answers 404. Writing under `blueprints/site/` or `renders/` or to `MODEL.md` never triggers a rebuild.
- A map level shows the focus node's children as cards, the focus as a frame, outside nodes they talk to as neighbours, links rolled up to the cards they reach and merged both ways, context edges unlabelled, and packed levels when most members have no link to each other. `mapViews` lists `map` then `map.<id>` for every node with children in tree order; `mapScene` answers null for an unknown node or a leaf.
- `blueprint:render` builds first, refuses an unknown view id listing valid ids, plans each view's PNG from the built SVG's width and height (`planRenders`), and screenshots at device scale factor 2 through Playwright found by `chromiumFrom` (`renderPlan`), writing `blueprints/renders/<id>.png`. Tests that read the disk, use elkjs or render outside a browser environment are `// node-only`; render tests never launch a browser.
- Every command works on `projectRoot(ctx.projectDir)`, the nearest folder holding a `package.json`. `blueprint:check` writes nothing; `blueprint:inspect` answers 1 with up to five close ids for an unknown id.
- A rule `guide/AGENTS.md` names exists: it mentions only files, commands, exports and check rules that the package has. When a check rule is added it is added to the guide, and when one is removed or renamed the guide changes with it.
- The view ids `map`, `map.<id>`, `data`, `data.<id>`, `flow.<id>` and `machine.<id>` are a contract shared by the explorer, `blueprint:render` and `blueprint:readme`: `mapViews`, `dataViews`, `flowViewId` and `machineViewId` produce them, the explorer's hash routes open them and the renderer and README writer name the built SVGs by them.
- `new.ts` copies a template folder under `templates/` verbatim into `blueprints/`; a template is a complete starter `blueprints/` folder that loads with no findings, and `templates/` and `new.ts` ship in the package's `files`.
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
