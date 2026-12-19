/**
 * @file `inspectNode`: one node's description has its place in the tree and every record that
 * touches it, is deterministic and answers null for an unknown id.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { inspectNode } from "../inspect.ts";
import { mergeParts } from "../merge.ts";
import type { Blueprint } from "../types.ts";

const merged = mergeParts(
  { title: "Demo" },
  [
    {
      origin: { file: "model/app.ts" },
      part: {
        nodes: {
          app: {
            kind: "system",
            name: "App",
            summary: "The app",
            tech: "TypeScript",
            milestone: "m1",
            source: ["src/app.ts"],
            tags: ["web"],
            zone: "core",
            fields: [{ name: "id", type: "string", key: "pk" }],
          },
          db: { kind: "store", name: "Database", parent: "app", summary: "Database", tech: "SQLite" },
        },
        links: [
          { from: "app", to: "db", id: "q", label: "queries", via: "SQL", kind: "reads" },
          { from: "db", to: "app", id: "r", label: "replies", via: "RPC" },
        ],
        flows: { login: { title: "Login", steps: [{ from: "app", to: "db", text: "find user" }] } },
        machines: { order: { title: "Order", of: "app", states: ["idle"], initial: "idle", transitions: [] } },
        zones: { core: { title: "Core" } },
        decisions: { d: { title: "Use SQL", choice: "SQLite", affects: ["app"] } },
        milestones: { m1: { title: "First" } },
        tours: { t: { title: "Tour", steps: [{ title: "Start", text: "Look", focus: "app" }] } },
      },
    },
  ],
  { app: "Long notes." },
);
const blueprint: Blueprint = merged.blueprint;
const app = inspectNode(blueprint, "app") ?? "";
const db = inspectNode(blueprint, "db") ?? "";

ok("inspect prints name, id, kind and status", app.includes("App (app)") && app.includes("system · built"));
ok("inspect prints the breadcrumb from the root", app.includes("path: App (`app`)") && db.includes("path: App (`app`) > Database (`db`)"));
ok("inspect prints summary, tech, milestone, zones, tags and source", app.includes("summary: The app") && app.includes("tech: TypeScript") && app.includes("milestone: m1") && app.includes("zones: core") && app.includes("tags: web") && app.includes("source: src/app.ts"));
ok("inspect prints fields and children", app.includes("fields:") && app.includes("`id` string (pk)") && app.includes("children: db"));
ok("inspect prints links out and in with details", app.includes('-> db "queries" (reads, via SQL) [built]') && app.includes('<- db "replies" (uses, via RPC) [built]'));
ok("inspect prints flows, machines, decisions and tours", app.includes("flows: login (Login)") && app.includes("machines: order (Order)") && app.includes("decisions: d (Use SQL)") && app.includes("tours: t (Tour)"));
ok("inspect prints the notes", app.includes("notes:") && app.includes("Long notes."));
eq("inspect is deterministic", inspectNode(blueprint, "app") ?? "", app);
eq("inspect answers null for an unknown id", String(inspectNode(blueprint, "missing")), "null");

{
  const layered = mergeParts(
    { title: "Layers" },
    [
      {
        origin: { file: "model/layers.ts" },
        part: {
          nodes: {
            edge: { kind: "component", summary: "Edge", layer: "adapters", side: "driving" },
            plain: { kind: "component", summary: "Plain" },
          },
          layers: { adapters: { title: "Adapters", order: 0 } },
        },
      },
    ],
    {},
  ).blueprint;
  const text = inspectNode(layered, "edge") ?? "";
  ok("inspect prints the layer title and side", text.includes("layer: Adapters · driving"));
  ok("inspect leaves out the layer line for an unlayered node", !(inspectNode(layered, "plain") ?? "").includes("layer:"));
}

done();
