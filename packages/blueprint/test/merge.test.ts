/**
 * @file The blueprint merge: defaults, parent placement, annotations, status inheritance, link ids
 * and statuses, flow participants, cycles and duplicate ids.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { mergeParts } from "../merge.ts";
import type { Finding, PartInput } from "../types.ts";

const merge = (parts: PartInput[], notes: Record<string, string> = {}) =>
  mergeParts(
    { title: "Demo", summary: "A demo" },
    parts.map((part, index) => ({ origin: { file: `p${index}.ts` }, part })),
    notes,
  );

const rules = (findings: Finding[], rule: string): Finding[] => findings.filter((finding) => finding.rule === rule);

{
  const result = merge([{ nodes: { app: { kind: "system", summary: "The app" } } }]);
  const node = result.blueprint.nodes["app"]!;
  eq("a node's name defaults to its id", node.name, "app");
  eq("node arrays default empty", JSON.stringify([node.source, node.tags, node.zones, node.fields]), "[[],[],[],[]]");
  eq("a root node's status defaults to built", node.status, "built");
  eq("a root has depth zero", String(node.depth), "0");
  eq("roots list the root", JSON.stringify(result.blueprint.roots), '["app"]');
  eq("the blueprint carries the config", JSON.stringify([result.blueprint.v, result.blueprint.title, result.blueprint.summary]), '[1,"Demo","A demo"]');
}

{
  const result = merge([
    { nodes: { sys: { kind: "system" } } },
    {
      parent: "sys",
      nodes: {
        api: { kind: "component" },
        web: { kind: "component", parent: "sys" },
      },
    },
  ]);
  eq("a part parent applies to nodes without one", result.blueprint.nodes["api"]!.parent ?? "missing", "sys");
  eq("a node's own parent wins over the part's", result.blueprint.nodes["web"]!.parent ?? "missing", "sys");
  eq("the child is listed under its parent", JSON.stringify(result.blueprint.nodes["sys"]!.children), '["api","web"]');
}

{
  const result = merge([
    {
      nodes: {
        b: { kind: "component", parent: "a" },
        a: { kind: "system" },
        c: { kind: "component", parent: "a" },
      },
    },
  ]);
  eq("roots keep definition order", JSON.stringify(result.blueprint.roots), '["a"]');
  eq("children keep definition order", JSON.stringify(result.blueprint.nodes["a"]!.children), '["b","c"]');
  eq("nodes are ordered depth-first with parents before children", JSON.stringify(Object.keys(result.blueprint.nodes)), '["a","b","c"]');
  eq("depths follow the tree", JSON.stringify([result.blueprint.nodes["a"]!.depth, result.blueprint.nodes["b"]!.depth, result.blueprint.nodes["c"]!.depth]), "[0,1,1]");
}

{
  const result = merge([
    { nodes: { dup: { kind: "system", name: "First" } } },
    { nodes: { dup: { kind: "system", name: "Second" } } },
  ]);
  const duplicates = rules(result.findings, "duplicate-id");
  eq("a duplicate node id is an error", String(duplicates.length), "1");
  ok("a duplicate names both files", (duplicates[0]?.message ?? "").includes("p0.ts") && (duplicates[0]?.message ?? "").includes("p1.ts"));
  eq("the first definition wins", result.blueprint.nodes["dup"]!.name, "First");
}

{
  const result = merge([{ nodes: { "bad id": { kind: "system" } } }]);
  eq("an invalid id is an error", JSON.stringify(rules(result.findings, "invalid-id").map((finding) => finding.id)), '["bad id"]');
  eq("an invalid node is left out", JSON.stringify(Object.keys(result.blueprint.nodes)), "[]");
}

{
  const result = merge(
    [
      {
        nodes: {
          app: { kind: "system", name: "Old", summary: "Old summary", tech: "Old tech", status: "built", milestone: "m1", source: ["src/a"], tags: ["a"], zone: "z1" },
        },
        milestones: { m1: { title: "One" } },
        zones: { z1: { title: "Zone one" }, z2: { title: "Zone two" } },
      },
      {
        annotate: {
          app: {
            name: "App",
            summary: "New summary",
            tech: "TypeScript",
            status: "next",
            milestone: "m1",
            source: ["src/a", "src/b"],
            tags: ["a", "b"],
            zone: ["z1", "z2"],
            icon: "lucide:app-window",
          },
        },
      },
    ],
    { app: "  The long notes.  " },
  );
  const node = result.blueprint.nodes["app"]!;
  eq("an annotation replaces scalar details", JSON.stringify([node.name, node.summary, node.tech, node.status, node.icon]), '["App","New summary","TypeScript","next","lucide:app-window"]');
  eq("an annotation appends arrays without duplicates", JSON.stringify([node.source, node.tags, node.zones]), '[["src/a","src/b"],["a","b"],["z1","z2"]]');
  eq("the annotation's origin is recorded", JSON.stringify(node.annotatedBy), '[{"file":"p1.ts"}]');
  eq("a notes file sets the trimmed notes", node.notes ?? "missing", "The long notes.");
}

{
  const result = merge([{ annotate: { missing: { name: "Nope" } } }]);
  eq("annotating an unknown node is unknown-ref", JSON.stringify(rules(result.findings, "unknown-ref").map((finding) => finding.id)), '["missing"]');
}

{
  const result = merge(
    [
      { nodes: { sys: { kind: "system", status: "next" }, comp: { kind: "component", parent: "sys" }, own: { kind: "component", parent: "sys", status: "built" } } },
      { nodes: { sub: { kind: "component", parent: "comp" }, dec: { kind: "system", status: "decided" }, dchild: { kind: "component", parent: "dec" }, build: { kind: "system", status: "building" }, bchild: { kind: "component", parent: "build" } } },
    ],
    {},
  );
  eq("a child inherits a next parent's status", result.blueprint.nodes["comp"]!.status, "next");
  eq("inheritance resolves top-down", result.blueprint.nodes["sub"]!.status, "next");
  eq("a child's own status wins", result.blueprint.nodes["own"]!.status, "built");
  eq("a decided parent is inherited", result.blueprint.nodes["dchild"]!.status, "decided");
  eq("a building parent is not inherited", result.blueprint.nodes["bchild"]!.status, "built");

  const links = merge([
    {
      nodes: {
        a: { kind: "system", status: "built" },
        b: { kind: "system", status: "next" },
        c: { kind: "system", status: "later" },
        d: { kind: "system", status: "building" },
      },
      links: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "a", to: "d" },
        { from: "a", to: "b", status: "built", id: "own" },
      ],
    },
  ]);
  eq("a link takes the highest-ranked end status", JSON.stringify(links.blueprint.links.map((link) => link.status)), '["next","later","building","built"]');
  eq("a link kind defaults to uses", links.blueprint.links[0]!.kind, "uses");

  const flows = merge([
    {
      nodes: { a: { kind: "system", status: "decided" }, b: { kind: "system", status: "built" }, c: { kind: "system", status: "later" } },
      flows: {
        f: {
          title: "Flow",
          steps: [
            { from: "a", to: "b", text: "one" },
            { from: "b", to: "c", text: "two" },
          ],
        },
        own: { title: "Own", status: "built", steps: [{ from: "b", to: "a", text: "back" }] },
      },
    },
  ]);
  eq("a flow takes the highest-ranked participant status", flows.blueprint.flows["f"]!.status, "later");
  eq("a flow's own status wins", flows.blueprint.flows["own"]!.status, "built");
}

{
  const result = merge([
    {
      nodes: { a: { kind: "system" }, b: { kind: "system" } },
      links: [
        { from: "a", to: "b" },
        { from: "a", to: "b" },
        { from: "a", to: "b", id: "named" },
        { from: "a", to: "b", id: "named" },
      ],
    },
  ]);
  eq("link ids default from and to, then gain #2", JSON.stringify(result.blueprint.links.map((link) => link.id)), '["a->b","a->b#2","named"]');
  eq("an explicit duplicate link id is an error", JSON.stringify(rules(result.findings, "duplicate-id").map((finding) => finding.id)), '["named"]');
}

{
  const result = merge([
    {
      nodes: { a: { kind: "system" }, b: { kind: "system" }, c: { kind: "system" }, d: { kind: "system" }, e: { kind: "system" }, f: { kind: "system" } },
      flows: {
        deep: {
          title: "Deep",
          steps: [
            { from: "b", to: "a", text: "hi" },
            { note: "over", over: ["c", "b"] },
            {
              frame: "alt",
              branches: [
                { label: "one", steps: [{ from: "a", to: "d", text: "q" }] },
                {
                  label: "two",
                  steps: [{ frame: "opt", label: "maybe", steps: [{ from: "e", to: "a", text: "r" }, { note: "m", over: "f" }] }],
                },
              ],
            },
          ],
        },
      },
    },
  ]);
  eq("flow participants follow first appearance through frames and notes", JSON.stringify(result.blueprint.flows["deep"]!.participants), '["b","a","c","d","e","f"]');
}

{
  const result = merge([{ nodes: { a: { kind: "system", parent: "b" }, b: { kind: "system", parent: "a" } } }]);
  eq("a parent cycle is an error", String(rules(result.findings, "parent-cycle").length), "1");
  eq("breaking a cycle leaves one root", JSON.stringify(result.blueprint.roots), '["a"]');
  eq("the other node hangs below it", JSON.stringify([result.blueprint.nodes["b"]!.parent, result.blueprint.nodes["b"]!.depth]), '["a",1]');
}

{
  const result = merge([{ nodes: { a: { kind: "system", parent: "ghost" } } }]);
  eq("an unknown parent is unknown-ref", String(rules(result.findings, "unknown-ref").length), "1");
  eq("an unknown parent is treated as a root", JSON.stringify(result.blueprint.roots), '["a"]');
  eq("a root has no parent", result.blueprint.nodes["a"]!.parent ?? "none", "none");
}

{
  const result = merge(
    [
      {
        machines: { life: { title: "Life", states: ["idle", { id: "done", final: true, label: "Done", note: "End" }], initial: "idle", transitions: [] } },
        decisions: { d: { title: "Pick", choice: "A" } },
        milestones: { m2: { title: "Two", order: 2 }, m0: { title: "Zero", order: 0 }, m9: { title: "Last" }, m1: { title: "One", order: 1 } },
        zones: { z: { title: "Zone" } },
        tours: { t: { title: "Tour", steps: [] } },
      },
    ],
    { ghost: "missing notes" },
  );
  eq("machine states are normalised", JSON.stringify(result.blueprint.machines["life"]!.states), '[{"id":"idle","label":"idle","final":false},{"id":"done","label":"Done","final":true,"note":"End"}]');
  eq("decision status defaults to accepted", result.blueprint.decisions["d"]!.status, "accepted");
  eq("milestone status defaults to next", result.blueprint.milestones["m0"]!.status, "next");
  eq("milestones sort by order then id, missing last", JSON.stringify(Object.keys(result.blueprint.milestones)), '["m0","m1","m2","m9"]');
  eq("notes for an unknown node warn unknown-ref", JSON.stringify(rules(result.findings, "unknown-ref").map((finding) => [finding.severity, finding.id])), '[["warning","ghost"]]');
}

{
  const result = merge([
    {
      layers: {
        edge: { title: "Edge", order: 2 },
        core: { title: "Core", order: 0 },
        app: { title: "App", order: 1 },
      },
    },
  ]);
  eq("layers are ordered by order, then id", JSON.stringify(Object.keys(result.blueprint.layers)), '["core","app","edge"]');
  eq("a layer keeps its title and order", JSON.stringify([result.blueprint.layers["core"]!.title, result.blueprint.layers["core"]!.order]), '["Core",0]');
}

{
  const result = merge([
    {
      nodes: {
        sys: { kind: "system", layer: "core" },
        child: { kind: "component", parent: "sys" },
        own: { kind: "component", parent: "sys", layer: "edge" },
        grand: { kind: "component", parent: "child" },
      },
      layers: { core: { title: "Core", order: 0 }, edge: { title: "Edge", order: 1 } },
    },
  ]);
  eq("a child inherits its parent's layer", result.blueprint.nodes["child"]!.layer ?? "missing", "core");
  eq("a grandchild inherits through its parent", result.blueprint.nodes["grand"]!.layer ?? "missing", "core");
  eq("a node's own layer wins over its parent's", result.blueprint.nodes["own"]!.layer ?? "missing", "edge");
}

{
  const result = merge([
    {
      nodes: { app: { kind: "system", summary: "App" } },
      layers: { core: { title: "Core", order: 0 }, edge: { title: "Edge", order: 1 } },
      annotate: {
        app: { layer: "edge", side: "driven" },
      },
    },
  ]);
  eq("an annotation sets layer and side", JSON.stringify([result.blueprint.nodes["app"]!.layer, result.blueprint.nodes["app"]!.side]), '["edge","driven"]');
}

done();
