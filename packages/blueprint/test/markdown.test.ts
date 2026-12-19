/**
 * @file `modelMarkdown`: the generated MODEL.md text has its sections and lines, leaves out empty
 * sections and is deterministic.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { modelMarkdown } from "../markdown.ts";
import { mergeParts } from "../merge.ts";
import type { Blueprint } from "../types.ts";

const merged = mergeParts(
  { title: "Demo", summary: "A demo model." },
  [
    {
      origin: { file: "model/app.ts" },
      part: {
        nodes: {
          app: { kind: "system", name: "App", summary: "The app", tech: "TypeScript", zone: "core", milestone: "m1" },
          db: { kind: "store", parent: "app", summary: "Database" },
          User: { kind: "entity", parent: "app", summary: "A user", fields: [{ name: "id", type: "string", key: "pk" }] },
        },
        links: [{ from: "app", to: "db", label: "queries", via: "SQL" }],
        flows: {
          login: {
            title: "Login",
            summary: "Sign in",
            steps: [
              { from: "app", to: "db", text: "find user" },
              { frame: "opt", label: "missing", steps: [{ from: "db", to: "app", text: "none" }] },
            ],
          },
        },
        machines: {
          order: {
            title: "Order",
            of: "app",
            states: ["idle", { id: "done", final: true }],
            initial: "idle",
            transitions: [{ from: "idle", to: "done", on: "go", guard: "ok", action: "save" }],
          },
        },
        zones: { core: { title: "Core" } },
        decisions: { d1: { title: "Use SQL", choice: "SQLite", context: "local", consequences: "one file", affects: ["db"] } },
        milestones: { m1: { title: "First", order: 1 } },
        tours: { t1: { title: "The walk", steps: [{ title: "Start", text: "Begin at the app", focus: "app" }] } },
      },
    },
  ],
  {},
);
const blueprint: Blueprint = merged.blueprint;
const text = modelMarkdown(blueprint);

ok("markdown has the title and summary", text.includes("# Demo") && text.includes("A demo model."));
ok("markdown says it is generated and never edited", text.includes("light blueprint:build") && text.includes("Never edit"));
ok("markdown has a tree line", text.includes("- **App** `app` system · TypeScript · built — The app"));
ok("markdown nests a child", text.includes("  - **db** `db` store · built — Database"));
ok("markdown lists entity fields", text.includes("    - `id` string (pk)"));
ok("markdown has the links table", text.includes("## Links") && text.includes("| `app` | `db` | uses | queries | SQL | built |"));
ok("markdown has a flow with participants and steps", text.includes("### Login") && text.includes("Participants: `app`, `db`") && text.includes("1. **app** → **db**: find user"));
ok("markdown nests a frame", text.includes("2. **opt** (missing)") && text.includes("1. **db** → **app**: none"));
ok("markdown has machine states, initial and a transition", text.includes("Initial: `idle`") && text.includes("- idle → done: on go [ok] / save") && text.includes("- `done` final"));
ok("markdown has a zone with members", text.includes("## Zones") && text.includes("Members: `app`"));
ok("markdown has a decision", text.includes("## Decisions") && text.includes("Choice: SQLite"));
ok("markdown has a milestone and names its users", text.includes("## Milestones") && text.includes("- Nodes: `app`"));
ok("markdown has a tour", text.includes("## Tours") && text.includes("1. **Start**: Begin at the app"));
eq("markdown is deterministic", modelMarkdown(blueprint), modelMarkdown(blueprint));

const small = mergeParts({ title: "Small" }, [{ origin: { file: "model/a.ts" }, part: { nodes: { a: { kind: "system", summary: "A" } } } }], {});
const smallText = modelMarkdown(small.blueprint);
ok("markdown leaves out a section that is empty", smallText.includes("## Tree") && !smallText.includes("## Links") && !smallText.includes("## Flows") && !smallText.includes("## Machines") && !smallText.includes("## Zones") && !smallText.includes("## Decisions") && !smallText.includes("## Milestones") && !smallText.includes("## Tours"));

{
  const layered = mergeParts(
    { title: "Layers" },
    [
      {
        origin: { file: "model/layers.ts" },
        part: {
          nodes: {
            core: { kind: "group", name: "Core group", layer: "domain", side: "driving" },
            child: { kind: "component", parent: "core", name: "Child" },
            edge: { kind: "component", name: "Edge component", layer: "adapters", side: "driven" },
          },
          layers: {
            adapters: { title: "Adapters", order: 2, summary: "Ways in and out." },
            domain: { title: "Domain", order: 0, summary: "The core rules." },
            application: { title: "Application", order: 1 },
          },
          links: [{ from: "core", to: "edge", label: "calls out" }],
        },
      },
    ],
    {},
  );
  const layeredText = modelMarkdown(layered.blueprint);
  ok("markdown has a Layers section ordered from the core outward", layeredText.includes("## Layers") && layeredText.indexOf("### Domain") < layeredText.indexOf("### Application") && layeredText.indexOf("### Application") < layeredText.indexOf("### Adapters"));
  ok("markdown prints each layer's id, order, summary and members with sides", layeredText.includes("`domain` · order 0") && layeredText.includes("The core rules.") && layeredText.includes("Members: `core` (driving)") && layeredText.includes("Members: `edge` (driven)"));
  ok("markdown leaves inherited children out of the ring's members", !layeredText.includes("`child` ("));
  ok("markdown lists outward links", layeredText.includes("Outward links:") && layeredText.includes("`core->edge`") && layeredText.includes("calls out"));
  ok("markdown tree lines show a node's layer", layeredText.includes("layer Domain (`domain`)") && layeredText.includes("layer Adapters (`adapters`)"));
}

done();
