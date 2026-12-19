# Blueprints

<!-- light:blueprint start: written by light blueprint, edits inside are replaced -->

This folder is the project's architecture as one model, built by `light blueprint` into an explorer (`blueprints/site/`) and boards a README can show. People read it to learn how the system fits together and where it is heading; keep it true and readable.

## The shape

- `blueprint.ts` names the model (`title`, `summary`), where its parts are (`model/**/*.ts` by default), its `sources` and `site.url` (where the explorer is published).
- `model/*.ts` each default-export `part({ ... })`: `nodes`, `links`, `flows`, `machines`, `zones`, `decisions`, `milestones`, `tours` and `annotate`. Split parts by area (`context.ts`, `backend.ts`, `flows.ts`, `roadmap.ts`); every part merges into one model, and an id means the same thing everywhere.
- `notes/<id>.md` is the long text of a node, shown in the explorer's inspector.
- `sources/*.ts` are importers this project wrote; `lightModels`, `lightApp` and `workspace` from `@lightstart/blueprint` read Light code. A node a source made is changed with `annotate`, never defined again.
- `site/`, `MODEL.md` and `renders/` are written by the commands. Never edit them.

## How to model

- **The tree is the map.** `parent` places a node; each node with children is a level the reader opens. Start from the people and outside systems around the system, then its containers (what runs or is deployed on its own), then components. Stop where a reader stops caring; code-level detail belongs to sources.
- **Four to ten children per level.** Past twelve, `light blueprint:check` warns: group them under a `group` node named for what they share (`Media and files`), not for their kind.
- **Kinds:** `person`, `external` (outside the system and outside its control), `system`, `container`, `component`, `store` (state on disk or in a database), `entity` (a data record with `fields`), `group`.
- **Names and summaries.** `name` is what a person says (`Store service`); the id is lowercase kebab-case, prefixed when a name repeats (`svc-store`, `shell-store`). Every node has a one-sentence `summary` in the present tense saying what it does, not what it is made of. `tech` says what it is made of.
- **Links at the depth they happen.** Link the two components that talk, not their containers; the map rolls links up to whatever level is shown. `label` is a short verb phrase (`installs apps`), `kind` is `uses`, `calls`, `reads`, `writes`, `sends` or `depends`, `via` names the protocol (`rpc`, `HTTP`, `CDP`). One link per relationship; repeated identical labels from one node say nothing.
- **Status says where it is heading.** `built` (default), `building`, `next`, `decided`, `later`, `retired`. A planned node or link carries `milestone`. Never mark planned work `built`; the Now/Next lens and the roadmap depend on it.
- **Flows** are the stories the system tells: a use case from its trigger to its end, five to fifteen steps, numbered as written. Steps name nodes at the depth the step happens; the explorer folds them to any depth. Use `alt`, `opt`, `loop` and `par` frames only for real branches.
- **Machines** are lifecycles of one node (`of`): states, `initial`, transitions with `on`, `guard` and `action`. Draw one when a thing has states people get wrong.
- **Decisions** record a choice and why, with `affects`. **Milestones** order the roadmap. **Tours** walk a new reader from the whole picture to one service and one flow in six to nine steps.
- **Layers** place containers or groups, not leaves, in `layers` (a `title` and `order`, with 0 the core) and give nodes a `layer` and `side` (`driving` calls in, `driven` is called out to); children inherit their parent's layer. The core is what everything depends on. A link from an inner layer to an outer one is an outward finding, not always a bug. Set `dependencyRule: "check"` in `blueprint.ts` when the project holds the rule.
- `source` paths point at the code a node is. Keep them real: `source-missing` reports drift.

## The loop

1. Edit the model (or `annotate` a source's node).
2. `light blueprint` builds and serves the explorer, rebuilding as files change; `light blueprint:build` builds once.
3. `light blueprint:check` must have no errors; fix warnings unless you can say why one stays.
4. `light blueprint:inspect <id>` prints everything the model says about a node; read it before changing one.
5. `light blueprint:render [view...]` writes PNGs to `blueprints/renders/`; look at the boards you changed.
6. `light blueprint:readme` refreshes the picture in the project's README.

## Never

- Never edit `site/`, `MODEL.md` or `renders/` by hand.
- Never define a node twice to change it; annotate it.
- Never draw a diagram the model does not hold; add it to the model.
- Never claim a check or a render passed without running it.

<!-- light:blueprint end -->

## This project

What this project adds: its terms, its areas and how its parts and tours are split.
