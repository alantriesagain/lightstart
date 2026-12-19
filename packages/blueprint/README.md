# @lightstart/blueprint

A project's software architecture as one model: a tree of nodes (people, external systems, systems, containers, components, stores, entities and groups) with links between nodes at any depth, flows, state machines, zones, decisions, milestones and tours. A project keeps the model under `blueprints/`; light loads its parts and sources, merges them into one deterministic model, checks it, prints it as `MODEL.md`, inspects one node, writes `blueprint.json` and draws each map level as SVG.

```bash
light blueprint [--build] [--port 5190] [--host 127.0.0.1]   # build, then serve the explorer
light blueprint:build                                        # write blueprint.json, MODEL.md and the site
light blueprint:check [--json] [--rules a,b]
light blueprint:inspect <id>
light blueprint:render [view...] [--theme light|dark]
light blueprint:readme [view] [--file README.md] [--url <explorer url>]
light blueprint:new [template] [--force]
```

A project declares the package in `devDependencies`. The CLI discovers `cli/commands/blueprint*.ts` from `node_modules`, so no registration is needed.

## The `blueprints/` folder

```
<project>/blueprints/
├── blueprint.ts      # default-exports defineBlueprint({ title, summary?, parts?, sources?, site? })
├── model/**/*.ts     # parts: each default-exports part({...}) (a PartInput); all merged into one model
├── notes/<id>.md     # optional long prose for a node
└── sources/*.ts      # optional project importers, each default-exports defineSource({ name, run(ctx) })
```

`blueprint.ts` (or `blueprint.js`) is the config. It holds the model's `title`, an optional `summary`, `parts` globs relative to `blueprints/` (default `model/**/*.ts` and `model/**/*.js`), `sources` (inline sources or module paths relative to `blueprints/`), `site` (`url` and `base` for links from a README) and `dependencyRule` (`"show"` by default, `"check"` to report outward dependencies). Keeping both `blueprint.ts` and `blueprint.js` is a load error.

A part is a plain object; `defineBlueprint`, `part` and `defineSource` are identity functions that exist for types. A part may add any of:

```ts
type PartInput = {
  parent?: string;
  nodes?: Record<string, NodeInput>;
  annotate?: Record<string, NodeDetails>;
  links?: LinkInput[];
  flows?: Record<string, FlowInput>;
  machines?: Record<string, MachineInput>;
  zones?: Record<string, ZoneInput>;
  layers?: Record<string, LayerInput>;
  decisions?: Record<string, DecisionInput>;
  milestones?: Record<string, MilestoneInput>;
  tours?: Record<string, TourInput>;
};
```

## Templates

`light blueprint:new [template] [--force]` copies one of the package's templates verbatim into `blueprints/`, writes the project's guide and skill, and prints `light blueprint` as the next command. Without a template it lists them with a one-line description; an unknown name exits 1 listing them. It refuses to replace an existing `blueprints/blueprint.ts` or `blueprints/blueprint.js` unless `--force` is given. `templateNames()` lists the templates and `copyTemplate(projectDir, name, { force })` copies one.

| Template | What it starts |
|---|---|
| `blank` | A small bookshop: a person, one system with two containers and a store under it, an external payment provider, links with labels and `via`, a seven-step flow with an `alt` frame, a four-state lifecycle, four architecture layers with sides, two decisions, two milestones with one planned node (`status: "next"` and `milestone`), notes for the system, and a five-step tour |
| `light-app` | The same shop with a Light app container `app` (`tech: "Light web app"`), `lightApp(".", { under: "app" })`, links to the orders backend and a part that annotates `app.controllers` and `app.views` |
| `workspace` | The same shop with a `packages` group under the system and `workspace(["packages/*"], { under: "packages" })` |

Every template loads with no findings when copied into an empty project; a project with a Light app or packages gets the matching nodes from its sources when they exist.

## Records

Every id matches `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/`. A record id defined twice for the same record type is a `duplicate-id` error naming both files; the first definition wins.

### Node

A node's id is its key under `nodes`. `NodeInput` is its definition; `BlueprintNode` is the merged node with defaults filled.

| Field | Meaning |
|---|---|
| `kind` | `person`, `external`, `system`, `container`, `component`, `store`, `entity` or `group` |
| `name` | Display name; defaults to the id |
| `summary` | One-line description; expected on every node except an `entity` |
| `tech` | The technology or language |
| `status` | `built`, `building`, `next`, `decided`, `later` or `retired` |
| `milestone` | The milestone id this node belongs to |
| `source` | Repository paths, relative to the project; a string or a list, stored as a list |
| `tags` | List of labels |
| `zone` / `zones` | A zone id or a list of zone ids; stored as `zones` |
| `layer` | The architecture layer id; children inherit their parent's layer |
| `side` | `driving` (calls in) or `driven` (called out to), for hexagonal adapters |
| `icon` | An icon name |
| `parent` | Parent node id; a part's `parent` fills it when a node names none |
| `fields` | An entity's fields, a list of `FieldInput` |
| `children` | Merged only: child ids in definition order |
| `depth` | Merged only: 0 for a root |
| `notes` | Merged only: the trimmed text of `blueprints/notes/<id>.md` |
| `origin` | Merged only: the file (and source name) that defined it |
| `annotatedBy` | Merged only: the origins that annotated it, in load order |

A field (`FieldInput` / `Field`) has `name`, optional `type`, optional `key` (`pk` or `fk`), optional `optional`, optional `ref` (an entity node id), optional `cardinality` (`1`, `0..1`, `*`, `0..*`, `1..*` or `n..m`) and optional `note`.

### Link

A link joins any two nodes at any depth.

| Field | Meaning |
|---|---|
| `id` | Explicit id, or `${from}->${to}`, then `${from}->${to}#2`, `#3` when taken |
| `from`, `to` | Node ids |
| `label` | Text on the link |
| `kind` | `uses` (default), `calls`, `reads`, `writes`, `sends` or `depends` |
| `via` | Protocol or channel, such as `rpc`, `HTTP`, `CDP` or `D-Bus` |
| `status` | Own status, else the highest-ranked status of its two ends |
| `milestone` | Milestone id |
| `note` | Extra text |

Status rank is `built` 0, `building` 1, `decided` 2, `next` 3, `later` 4, `retired` 5.

### Flow

A flow is a named sequence between nodes. Its id is its key under `flows`.

| Field | Meaning |
|---|---|
| `title` | Flow title |
| `summary` | Optional description |
| `status` | Own status, else the highest-ranked status among its participants |
| `milestone` | Milestone id |
| `steps` | Messages, notes and frames |
| `participants` | Merged only: node ids in order of first appearance |
| `id`, `origin` | Added by the merge |

A step is told apart by its keys: a message has `text` (`from`, `to`, `reply?`, `async?`, `via?`), a note has `note` (`over`: one node id or a list) and a frame has `frame`. An `opt` or `loop` frame holds `label?` and `steps`; an `alt` or `par` frame holds `branches`, each with `label?` and `steps`.

### Machine

A state machine, usually one node's lifecycle.

| Field | Meaning |
|---|---|
| `title` | Machine title |
| `of` | The node whose lifecycle it is |
| `summary` | Optional description |
| `states` | Strings, or `{ id, label?, final?, note? }`; normalised to `{ id, label, final, note? }` |
| `initial` | The initial state id |
| `transitions` | `{ from, to, on?, guard?, action? }` |
| `id`, `origin` | Added by the merge |

### Zone

| Field | Meaning |
|---|---|
| `title` | Zone title |
| `summary` | Optional description |
| `id`, `origin` | Added by the merge |

Nodes join a zone with `zone`.

### Layer

An architecture layer, as onion, clean and hexagonal styles draw it, ordered from the core outward. Nodes sit in a layer with `layer`; children inherit their parent's layer.

| Field | Meaning |
|---|---|
| `title` | Layer title |
| `order` | Position from the core: 0 is the core, larger numbers are further out |
| `summary` | Optional description |
| `id`, `origin` | Added by the merge |

Layers are ordered by `order`, then by id. A node's `side` is `driving` or `driven`.

### Decision

| Field | Meaning |
|---|---|
| `title` | Decision title |
| `date` | Optional date |
| `status` | `proposed`, `accepted` (default) or `superseded` |
| `context` | Why the decision came up |
| `choice` | What was chosen |
| `consequences` | What follows |
| `affects` | Node ids the decision shapes |
| `supersedes` | A decision id |
| `id`, `origin` | Added by the merge |

### Milestone

| Field | Meaning |
|---|---|
| `title` | Milestone title |
| `order` | Sort order; missing last |
| `status` | `done`, `active`, `next` (default) or `later` |
| `summary` | Optional description |
| `date` | Optional date |
| `id`, `origin` | Added by the merge |

Milestones are ordered by `order`, then by id. Nodes, links and flows name a milestone with `milestone`.

### Tour

| Field | Meaning |
|---|---|
| `title` | Tour title |
| `summary` | Optional description |
| `steps` | `{ title, text, focus?, highlight?, flow?, machine? }` |
| `id`, `origin` | Added by the merge |

## Merging and annotate

Parts are merged in load order, with every source before the parts. The merge:

- resolves a part's `parent` into each of its nodes that names no `parent`;
- applies `annotate` after all nodes are defined: scalar details (`name`, `summary`, `tech`, `status`, `milestone`, `icon`) replace the node's, while `source`, `tags` and `zone` are appended without duplicates, and the annotating origin is added to `annotatedBy`;
- defaults a node's `name` to its id, arrays to empty, `fields` to empty, and its status to its own, else an inherited `next`, `decided`, `later` or `retired` from its parent, else `built`;
- builds `children`, `depth`, `roots` and a `nodes` record ordered depth-first from the roots in definition order, with each node inheriting its parent's `layer`;
- breaks parent cycles and treats an unknown parent as a root, with a finding;
- fills link ids, kinds and statuses, and flow participants and statuses;
- normalises machine states and sorts milestones;
- sets a node's `notes` from `blueprints/notes/<id>.md`.

The result is deterministic: no dates and no randomness.

## Sources

A source reads the project and answers a part:

```ts
import { defineSource } from "@lightstart/blueprint";

export default defineSource({
  name: "code",
  run(ctx) {
    return {
      nodes: { app: { kind: "component", summary: `${ctx.glob("src/**/*.ts").length} files`, source: ["src"] } },
    };
  },
});
```

A source's `run(ctx)` receives a `SourceContext` whose paths are relative to the project root: `root`, `glob(pattern)` (segments, `*` and `**`), `exists(path)`, `read(path)` and `readJson(path)`. Its part's nodes carry an origin of `{ file: <module path>, source: <name> }`; an inline source uses the config file as its origin. Sources run in config order before the parts. A source that throws is a `load` error and the other sources and parts continue.

### Built-in sources

`@lightstart/blueprint` ships three node-only source factories. All paths they report in `source` are project-relative with forward slashes, and all ids are sanitized to `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/` (other characters in a file base name become `-`). Their output is deterministic.

**`lightModels(dir, { under?, prefix?, name?, inferRefs? })`** — default name `light-models`, prefix `model.`, `inferRefs` on. Globs `<dir>/**/*.ts` and `<dir>/**/*.js`, skipping `*.test.*`, `*.d.ts`, `index.*`, and paths under `node_modules` or `test/`. It imports each module and reads the default export's `.name` and `.schema`. A module that cannot be imported is skipped; the source prints one `console.warn` line prefixed `[@lightstart/blueprint]` with the count. Each model becomes an `entity` node `${prefix}${name}`, with `name`, `parent: under` when given, `source: [file]`, `tags: ["model", "store:<store>"]` when `$store` is set, and a `summary` from its `@file` JSDoc header or first top-level JSDoc block before `export type`/`export default`. Fields start with `{ name: "id", type: "string", key: "pk" }`, then each schema field except `$` keys: plain fields have `$type` with `?` when optional; `belongs`/`one` become `→ <target>` with `key: "fk"` for `belongs`, `cardinality: "1"` and `ref: <prefix><target>` when that model was read; `many`/`belongs_many` become `→ <target>[]` with `cardinality: "*"`. With `inferRefs`, a string field named after another read model (or that name with `_id` or `Id` appended) becomes a reference to it, with `type: "→ <name>"` (`?` when optional), `cardinality: "0..1"` when optional and `"1"` when required, its `ref` and a note that it was inferred from the field's name. A relationship to an unread model keeps its type and drops `ref`. Nodes are ordered by id.

**`lightApp(dir, { under?, prefix?, models?, modelPrefix?, name? })`** — default name `light-app`, prefix `${under ?? "app"}.`. Reads `src/controllers/*.{js,ts}`, `src/views/*.{js,ts}`, and unless `models: false`, `src/models/*.{js,ts}` (tests skipped). It creates `group` nodes `${prefix}controllers` ("Controllers"), `${prefix}views` ("Views") and, when models are read and at least one exists, `${prefix}models` ("Models"), each with `parent: under`. Each controller is a `component` `${prefix}controller.<base>` tagged `["controller"]`, each view a `component` `${prefix}view.<base>` tagged `["view"]`, each with `parent` its group, `source` its file and a JSDoc summary. Models are built as `lightModels` would with `parent` the models group and id prefix `modelPrefix` (default `model.`). Links come from static imports parsed by regex (`import … from "…"`, `import "…"`, `export … from "…"`; `import type` and `export type` ignored): view → controller (`label: "uses"`), controller → controller (`label: "uses"`), controller → model (`kind: "reads"`, `label: "model"`), and view → controller for a `sync: "<name>"` literal where that controller exists (`label: "sync"`). One link per pair, deterministic order. With `models: false`, model links still point to `${modelPrefix ?? "model."}<name>`, taking the model file's base name or the last path segment of a package import containing `/models/`.

**`workspace(globs, { under?, prefix?, name?, kind? })`** — default name `workspace`, prefix `pkg.`, kind `component`. For each folder matched by `globs` holding a `package.json`, it creates a node `${prefix}${folder base name}` with `kind`, `name` from `package.json`, `tech: "package"`, `summary` from `description`, `source: ["<folder>/package.json"]` and `parent: under`. Each matched package links to every other matched package named in its `dependencies` or `devDependencies` with `kind: "depends"`.

```ts
import { defineBlueprint, lightApp, lightModels, workspace } from "@lightstart/blueprint";

export default defineBlueprint({
  title: "My app",
  sources: [
    lightModels("src/models", { under: "app" }),
    lightApp(".", { under: "app" }),
    workspace(["packages/*"], { under: "repo" }),
  ],
  parts: ["model/**/*.ts"],
});
```

A part annotates a source's node with `annotate`, naming it by its id; scalar details replace the node's, while `source`, `tags` and `zone` append without duplicates and the annotating origin is recorded in `annotatedBy`. The `under` node a source points at can be defined by a part:

```ts
import { part } from "@lightstart/blueprint";

export default part({
  nodes: {
    app: { kind: "system", summary: "My app" },
  },
  annotate: {
    "model.user": { status: "built", tags: ["core"], icon: "user" },
  },
});
```

## Commands

- `light blueprint [--build] [--port 5190] [--host 127.0.0.1]` builds the blueprint, prints its findings and counts, and unless `--build` is given serves `blueprints/site/` through `serveBlueprint`. It rebuilds 150 ms after a file under `blueprints/` changes, ignoring `site/`, `renders/` and `MODEL.md`, and reloads open pages through an event stream at `/__reload` injected into the served `index.html` only. A rebuild with errors keeps the last good site and reports them. The port takes the next of 20 when busy; `0` asks the system, and the host defaults to `127.0.0.1`. `serveUntilSignal` closes the server on SIGINT or SIGTERM.
- `light blueprint:build` loads and checks the model. When there is no blueprint or any error it writes nothing and exits 1. Otherwise it writes `blueprints/site/blueprint.json` (`JSON.stringify(blueprint, null, 2)` plus a newline), `blueprints/MODEL.md`, every map, data, flow and machine view's SVGs and the explorer's `index.html`, `explorer.css`, `explorer.js` and `icons.json`, and prints the findings, written paths and counts.
- `light blueprint:check [--json] [--rules a,b]` loads and checks without writing. `--json` prints the findings array; `--rules` keeps only the named rules. Any error exits 1; warnings only report.
- `light blueprint:inspect <id>` prints one node with its tree path, details, fields, children, links in and out, flows, machines, decisions, tours and notes. An unknown id exits 1 and lists up to five node ids containing the given text.
- `light blueprint:render [view...] [--theme light|dark]` builds first, then renders the named views or every view in the chosen theme (default `light`) to `blueprints/renders/<id>.png` through Playwright. An unknown view name exits 1 and lists the valid view ids.
- `light blueprint:readme [view] [--file README.md] [--url <explorer url>]` builds first, then writes one view's picture into a README between the `light:blueprint-readme` markers, linked to the explorer when a URL is given or `site.url` is set.
- `light blueprint:new [template] [--force]` copies a template into `blueprints/`, writes the guide and skill, and prints the next command; without a template it lists them with one-line descriptions.

Every command works on the nearest folder holding a `package.json`, so running inside `blueprints/` still finds the project.

## The README picture

`light blueprint:readme [view] [--file README.md] [--url <explorer url>]` builds the blueprint, then writes a `<picture>` block with the view's light and dark boards into the README (`--file`, default `README.md`) between the `light:blueprint-readme start` and `light:blueprint-readme end` markers. Board paths are relative to the README's folder. The view defaults to `map` and may be any built view (`map.<id>`, `flow.<id>`, `machine.<id>`, `data`, `data.<id>`); an unknown view exits 1 listing the valid ones. With `--url`, or else `site.url` from `blueprint.ts`, the picture links to that view in the published explorer (`#/map`, `#/map/<id>`, `#/flows/<id>`, `#/lifecycles/<id>`, `#/data/<id>`); without one it has no link and the command says so. `readmeBlock` builds the block, `placeBlock` replaces the block between its markers or appends it at the end, and `writeReadme` writes the README and throws when the light board has not been built. The file is written only when its text changes.

## The guide and skill

`light blueprint`, `light blueprint:build` and `light blueprint:new` write two files into a project. `blueprints/AGENTS.md` is the project's modelling guide: the text between the `light:blueprint start` and `light:blueprint end` markers comes from the package's `guide/AGENTS.md` and is refreshed, while everything before and after the markers is the project's and is kept. A file without the markers is the owner's and is kept. `.claude/skills/software-blueprint/SKILL.md` is refreshed while it carries the `source: "@lightstart/blueprint:` line; a copy without that line and a symbolic link are kept. `refreshGuide`, `refreshSkill`, `writeGuide` and `writeSkill` answer `created`, `updated`, `unchanged` or `kept`.

## The `serve:after` hook

When a project has a `blueprints/blueprint.ts` or `blueprints/blueprint.js`, the package's `serve:after` hook (`cli/hooks/serve.after.ts`) runs beside `light serve`: it builds the blueprint and serves the explorer on the next free port from 5190, on `0.0.0.0` when the server is exposed to the LAN and `127.0.0.1` otherwise, rebuilds as `blueprints/` changes, warns when a rebuild has errors, and closes the server on shutdown. An ephemeral server is left alone, and a blueprint with errors is reported instead of served.

## `blueprint.json` and `MODEL.md`

`blueprints/site/blueprint.json` is the merged model (`Blueprint` in `types.ts`): `v: 1`, `title`, optional `summary`, `site` and `dependencyRule`, `roots`, `nodes`, `links`, `flows`, `machines`, `zones`, `layers`, `decisions`, `milestones` and `tours`, with each record's `origin` and the source name when it came from a source.

`blueprints/MODEL.md` is the model as readable Markdown: the title and summary, a line saying it is generated by `light blueprint:build` and never edited, then the sections that have content — Tree (the nested node list, with entity fields and each node's layer), Links (a table of from, to, kind, label, via and status), Flows (participants and numbered steps with nested frames), Machines (states, initial and transitions), Zones (members), Layers (rings from the core outward with their members and sides, and the links that point outward), Decisions, Milestones (with what names each) and Tours.

## Map views and SVG

The map is one level per node that has children, plus the top level `map`. A level's view id is `map` at the top and `map.<node>` for a node whose children it shows. `mapViews` lists every id in tree order, and `mapViewId` names one.

A level shows the focus node's children as member cards (the roots on the top level), the focus as a frame around them (there is no frame on the top level), and the nodes outside the focus that its descendants talk to as compact neighbour cards. Links roll up to the cards they reach; a link whose two ends are the same card drops out. Two links between the same pair in opposite directions merge into one edge marked as both ways, with a head at each end. Edges that reach a neighbour or the frame are context edges, drawn fainter and without a label. Labels aggregate the links they cover: one link keeps its label, several with the same label show `label ×n`, different labels show `first +n-1`, and links without labels show `n links`. A neighbour with mostly inward links sits upstream, otherwise downstream; the scene marks the edge `reversed` when it is laid out opposite its arrow. A level where most of its members have no link to another member is packed: its inside is laid out on its own and the links that leave it are drawn to the frame.

`layoutMap` places a level with elkjs (`EPL-2.0 OR GPL-3.0-or-later`) and ELK's layered algorithm. It answers absolute boxes for the frame and cards and routes with labels for the edges, and the same scene always gives the same layout. `renderMapSvg` draws a placed level as one standalone SVG with the light or dark palette, or bare without its title and breadcrumb; `lucideIcon` reads `@iconify-json/lucide` for the card icons.

`light blueprint:build` writes each level to:

- `blueprints/site/svg/<id>.light.svg` and `blueprints/site/svg/<id>.dark.svg`, standalone boards with the header in each theme;
- `blueprints/site/views/<id>.svg`, the bare light board for the explorer to frame.

Before writing, a build removes stale `*.svg` files in `blueprints/site/svg` and `blueprints/site/views` that it no longer produces, and leaves every other file alone. `light blueprint:render` screenshots each built `blueprints/site/svg/<id>.<theme>.svg` into `blueprints/renders/<id>.png` at device scale factor 2, with the page sized to the SVG's width and height. The package exports `mapViews`, `mapScene`, `mapViewId`, `CARD`, `layoutMap`, `renderMapSvg`, `KIND_ICONS`, `lucideIcon`, `renderViews`, `planRenders`, `renderPlan`, `measure`, `wrap` and `ellipsize` with their types.

## Flows

A flow draws as a sequence diagram at a chosen tree depth. `layoutFlow(blueprint, id, depth)` folds every participant deeper than `depth` into its ancestor at that level; a message whose two ends are the same node stays a `self` item, and a message between two parts of the same folded lane is folded away (`folded` counts those). Steps keep the numbers they have as written at every depth. Lanes appear in order of first appearance and are spaced so every message label (step number, text and `via`) fits between its lane ends. Notes span their participant lanes; `opt` and `loop` frames hold `steps`, `alt` and `par` frames hold labelled branches, frames enclose the lanes their steps use and nest. `flowDeepest(blueprint, flow)` is the deepest level among its participants, `flowViewId(id)` names the view `flow.<id>`, and `renderFlowSvg` draws a placed flow in the light or dark palette, with or without its header. The explorer's `#/flows/<id>` page draws the flow live at the depth the reader picks and keeps each step's number at every depth.

## Lifecycles

`layoutMachine(blueprint, id)` places a state machine left to right with elkjs: a transition whose end is not one of the machine's states is left out, states do not overlap, and the start dot sits left of the initial state. `transitionText` writes a transition in full as `on [guard] / action`; `transitionLabel` draws only the event and guard (or the action when it is alone), wraps to at most two lines and fits the label box. `machineViewId(id)` names the view `machine.<id>`; `renderMachineSvg` draws the placed machine and marks a final state with a `state-ring`, writing the owner's name in the breadcrumb when it has one. The explorer's `#/lifecycles/<id>` page shows the prebuilt board beside every state and transition in full.

## Data

`dataViews(blueprint)` lists one data view per node with entity children (`data.<id>`) and `data` when roots are entities; `dataViewId(owner)` names one. `layoutData(blueprint, owner)` places the owner's entity children as tables (name, store tag and fields with their type and `pk`/`fk` key) and entities outside the owner they reference as compact `outside` tables; a node with no entity children answers null. A field's `ref` makes an edge between two tables; a pair of entities referencing each other merges into one relation with both ends set, and labels join the field names. Crow's-foot ends map from `cardinality`: `1` is `one` (two bars), `0..1` is `optional` (a bar and a ring), `1..*` or `n..m` starting at 1 is `some` (a bar and a foot), `*` and the remaining values are `many` (a foot), and a missing cardinality is `none`. `lightModels` makes `belongs`/`one` fields with `cardinality: "1"` (`belongs` gets `key: "fk"`), `many`/`belongs_many` with `cardinality: "*"`, and inferred references from string fields named for another model (`inferRefs`, on by default), with `cardinality: "0..1"` when optional and `"1"` when required. `renderDataSvg` draws the placed view; the explorer's `#/data/<id>` page shows the prebuilt board.

## Layers

`layoutLayers(blueprint)` draws the model as onion and clean architecture rings from the core outward: each layer declared with `layers` has a title and an `order` (0 is the core), nodes join a layer with `layer`, and a child inherits its parent's layer. Only nodes whose parent is not in the same layer are members of the ring, so placing a container or group in a layer stands for what is inside it. Hexagonal adapters sit on the sides: `side: "driving"` on the left, `side: "driven"` on the right, with the core in the middle.

A link from a node in a layer nearer the core to one further out points outward. `outwardLinks(blueprint)` finds them, each ring's crossing counts the links between a member pair, and the board shows a `↗ n outward` badge on a member that has them, and a legend over the rings says what it counts. `layerIndex`, `layerMembers`, `layerMemberOf`, `layoutLayers` and `renderLayersSvg` are pure. The view id is `layers`: `light blueprint:build` writes `blueprints/site/svg/layers.light.svg`, `blueprints/site/svg/layers.dark.svg` and `blueprints/site/views/layers.svg`. The explorer's Layers page (`#/layers`, `#/layers?n=<id>`) shows the rings and every outward link; hovering a part lights its own. The inward arrow and label say `Dependencies point inward`.

With `dependencyRule: "show"` (the default) outward links are only drawn. With `dependencyRule: "check"` in `blueprint.ts`, `light blueprint:check` reports each as a `layer-direction` warning.

A layer marked `crossCutting: true` (observability, security, configuration) is a concern across the other layers: it is drawn as a dashed ring at its `order` (outermost when it is a service outside the system, such as a hosted log platform; between the application and the platform when the system keeps its own journal), and a link into it never counts as pointing outward, so code writing to a journal is not reported as depending on an outer ring.

## Tours

A tour is a named list of steps. `step.title` and `step.text` are the tour card, with the text rendered as Markdown, and the step chooses the page behind the card: `flow` opens `#/flows/<id>`, `machine` opens `#/lifecycles/<id>`, `focus` opens that node's map level when it has children or its parent's level with it selected when it is a leaf, and `highlight` lights those nodes on the map. A step with `highlight` but no `focus` opens the map of the first highlighted node's parent; a step with none of these opens the top map. The overview lists tours; a tour card shows the step count, Back, Next and Finish, and keeps the position in `#/tour/<id>/<step>`.

## Checking

`light blueprint:check` reports the findings of the merge and the model check:

| Rule | Severity | What it finds |
|---|---|---|
| `invalid-id` | error | a record id that is not letters, digits, underscores, dots or dashes, starting with a letter or digit |
| `duplicate-id` | error | a record id defined more than once for the same record type; the first wins and both files are named |
| `unknown-ref` | error | a link end, field `ref`, milestone, zone, layer, flow step node, machine `of`/state, tour `focus`/`highlight`/`flow`/`machine`, decision `affects`/`supersedes` or annotation naming an unknown record; a notes file for an unknown node is a warning |
| `parent-cycle` | error | a node whose parent chain loops; the cycle is broken and the node treated as a root |
| `invalid-value` | error | an unknown node kind, status, side, link kind, decision or milestone status, frame kind, a field `key` other than `pk`/`fk`, a malformed `cardinality`, or a field `ref` pointing at a non-entity node |
| `empty` | error | a flow with no steps, a frame with no steps or branches or an empty branch, a machine with no states, a tour with no steps, or a message or note with empty text |
| `machine-initial` | error | a machine whose initial state is not one of its states |
| `load` | error | a config, part or source that could not be loaded, or both/missing config files |
| `missing-summary` | warning | a node other than an `entity` with no summary |
| `source-missing` | warning | a node `source` path that does not exist under the project |
| `crowded` | warning | more than twelve roots, or a node with more than twelve children; group them under a `group` node |
| `status-order` | warning | a node with a lower rank than its `next`, `decided`, `later` or `retired` parent, or a `built` link with an end that is not built |
| `state-unreachable` | warning | a machine state not reachable from the initial state through transitions |
| `unused` | warning | a zone or milestone that nothing names |
| `self-link` | warning | a link whose `from` equals its `to` |
| `layer-direction` | warning | with `dependencyRule: "check"`, a link from a node in an inner layer to one in an outer layer |

Every finding has `rule`, `severity`, `message`, and `at` (the origin file) and `id` when it is about a record.

## The explorer

`blueprints/site/` holds a static explorer for the model. The route lives in the address hash, so every link and asset is relative and the site works from a local server or any host under any path.

- `#/` is the overview: the title, summary, counts by kind, the status bar, the top map, "Start here" cards for the children of root systems, milestones, and decisions.
- `#/map` shows the top map level, and `#/map/<focus>` shows the level whose frame is that node; `?n=<node>` selects a node and `?e=<from->to>` selects a drawn edge.
- `#/decisions` lists the decisions with the selected one open; `#/roadmap` lists milestones in order with the parts each touches; `#/layers` shows the architecture rings and outward links, with `?n=<node>` selecting a member.

On the map, drag pans and the wheel or a pinch zooms. The view fits the board no smaller than 0.5, so a wide level starts at its upstream edge. Hovering a card lights its links and fades the rest. A click selects a card or an edge; double-clicking a card with children zooms into it as the next level's frame, and double-clicking a neighbour goes to the neighbour's level. Esc clears the selection, then goes up a level; Enter opens the selected card. The All, Now and Next lens fades planned work or built work.

The inspector shows the selected node's kind, status, tree path, tech, summary, an Open action when it has children, notes rendered as Markdown through `@lightstart/markdown` with no raw HTML, what is inside it, its fields, what it talks to and what is used by with each link's label, `via` and kind, flows, lifecycle, decisions, milestone, zones, source and tags. A selected edge shows the links rolled into it. The sidebar holds the outline of the tree, and `/` or ⌘K opens search over nodes, decisions and milestones. Light and dark themes follow the system, with a toggle kept in `localStorage`; the inlined boards are restyled through the `PALETTES` exported by `svg.ts`.

## Publishing

`blueprints/site/` is a complete static site: `index.html`, `explorer.css`, `explorer.js`, `icons.json` (`siteIcons`, the Lucide icons for each kind, each node's `icon` and the explorer's controls), `blueprint.json`, the bare `views/<id>.svg` boards and the themed `svg/<id>.light.svg` and `svg/<id>.dark.svg` boards. Copy or deploy the folder as-is to any static host or path, commit it to the repository, or build it in CI.

For a README diagram, use the boards with their header and `<picture>` with `prefers-color-scheme`:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="blueprints/site/svg/map.dark.svg" />
  <img src="blueprints/site/svg/map.light.svg" alt="The architecture map" />
</picture>
```
