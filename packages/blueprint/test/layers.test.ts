/**
 * @file The layers helpers and view: layer membership, outward links, rings that grow from the
 * core, hexagonal sides, crossings per member pair, and the drawn board's members, badge and
 * inward text in both palettes.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { layerIndex, layerMemberOf, layerMembers, layoutLayers, outwardLinks, renderLayersSvg } from "../layers.ts";
import { mergeParts } from "../merge.ts";

const { blueprint } = mergeParts(
  { title: "Layered" },
  [
    {
      origin: { file: "model/layers.ts" },
      part: {
        layers: {
          domain: { title: "Domain", order: 0, summary: "The core" },
          application: { title: "Application", order: 1 },
          adapters: { title: "Adapters", order: 2 },
          infrastructure: { title: "Infrastructure", order: 3 },
        },
        nodes: {
          group: { kind: "group", name: "Core", summary: "Core group", layer: "domain", side: "driving" },
          child: { kind: "component", parent: "group", name: "Child", summary: "Child" },
          appNode: { kind: "component", name: "App", summary: "App", layer: "application" },
          drive: { kind: "component", name: "Drive", summary: "Driving adapter", layer: "adapters", side: "driving" },
          driven: { kind: "component", name: "Driven", summary: "Driven adapter", layer: "adapters", side: "driven" },
          infraNode: { kind: "store", name: "Store", summary: "Store", layer: "infrastructure" },
          loose: { kind: "component", name: "Loose", summary: "Unlayered" },
        },
        links: [
          { from: "group", to: "drive", label: "out one" },
          { from: "child", to: "drive", label: "out two" },
          { from: "drive", to: "group", label: "in one" },
          { from: "loose", to: "drive", label: "loose in" },
          { from: "drive", to: "loose", label: "loose out" },
          { from: "group", to: "child", label: "inside" },
        ],
      },
    },
  ],
  {},
);

const members = layerMembers(blueprint);
eq("layerIndex counts from the core outward, -1 for no layer", JSON.stringify([layerIndex(blueprint, blueprint.nodes["group"]), layerIndex(blueprint, blueprint.nodes["infraNode"]), layerIndex(blueprint, blueprint.nodes["loose"])]), "[0,3,-1]");
eq("layerMembers shows a group placed in a layer and not its children", JSON.stringify(members["domain"]!.map((node) => node.id)), '["group"]');
eq("layerMembers lists every layer's shown nodes", JSON.stringify(Object.fromEntries(Object.entries(members).map(([id, list]) => [id, list.map((node) => node.id)]))), '{"domain":["group"],"application":["appNode"],"adapters":["drive","driven"],"infrastructure":["infraNode"]}');
eq("layerMemberOf finds the nearest shown ancestor", layerMemberOf(blueprint, "child", new Set(["group", "drive"])) ?? "missing", "group");

const outward = outwardLinks(blueprint).map((link) => link.id);
eq("outwardLinks finds inner-to-outer links only", JSON.stringify(outward), '["group->drive","child->drive"]');
ok("outwardLinks leaves out links touching unlayered nodes and links pointing inward", !outward.includes("drive->group") && !outward.includes("loose->drive") && !outward.includes("drive->loose"));

{
  const plain = mergeParts(
    { title: "Plain" },
    [
      {
        origin: { file: "p.ts" },
        part: {
          layers: { domain: { title: "Domain", order: 0 } },
          nodes: { loose: { kind: "component", summary: "No layer" } },
        },
      },
    ],
    {},
  ).blueprint;
  eq("layoutLayers answers null without placed nodes", String(layoutLayers(plain)), "null");
}

const layout = layoutLayers(blueprint)!;
ok("layoutLayers places the rings from the core outward", layout !== null && layout.rings.length === 4 && layout.rings.map((ring) => ring.layer.id).join(",") === "domain,application,adapters,infrastructure");
ok(
  "ring radii increase from the core outward",
  layout.rings.every((ring, index) => index === 0 ? ring.outer > 0 : ring.inner >= layout.rings[index - 1]!.outer && ring.outer > layout.rings[index - 1]!.outer),
);
const anglesOk = layout.rings.every((ring) => {
  if (ring.inner === 0) return ring.sectors.every((sector) => sector.a0 === sector.a1);
  const sorted = [...ring.sectors].sort((a, b) => a.a0 - b.a0);
  return sorted.every((sector, index) => sector.a1 > sector.a0 && (index === 0 || sorted[index - 1]!.a1 <= sector.a0 + 1e-9));
});
ok("each ring's sectors stay within its angles and do not overlap", anglesOk);

const adapterRing = layout.rings.find((ring) => ring.layer.id === "adapters")!;
const driven = adapterRing.sectors.find((sector) => sector.id === "driven")!;
const driving = adapterRing.sectors.find((sector) => sector.id === "drive")!;
ok("driven members sit on the right half and driving members on the left", driven.x > layout.cx && driving.x < layout.cx);

eq("one crossing per member pair carries its links", JSON.stringify(layout.crossings.map((crossing) => [crossing.from, crossing.to, crossing.links.length])), '[["group","drive",2]]');

const membersShown = layout.rings.flatMap((ring) => ring.sectors).filter((sector) => !sector.detail);
const details = layout.rings.flatMap((ring) => ring.sectors).filter((sector) => sector.detail);
const svg = renderLayersSvg(layout, { theme: "light", icon: () => "" });
const dark = renderLayersSvg(layout, { theme: "dark", icon: () => "" });
eq("renderLayersSvg draws one ring-member group per member", String((svg.match(/class="node ring-member/g) ?? []).length), String(membersShown.length));
eq("the core lists what its members hold", String((svg.match(/class="node core-item/g) ?? []).length), String(details.length));
ok("the core's detail rows stay inside its circle", details.every((sector) => Math.hypot(sector.x - layout.cx, sector.y - layout.cy) < layout.rings[0]!.outer));
ok("renderLayersSvg draws the outward count badge", svg.includes("↗ 2 outward"));
ok("renderLayersSvg says dependencies point inward", svg.includes("Dependencies point inward"));
ok("renderLayersSvg differs in the dark palette", svg !== dark);

{
  const crossing = mergeParts(
    { title: "Across" },
    [
      {
        origin: { file: "model/x.ts" },
        part: {
          layers: {
            core: { title: "Core", order: 0 },
            logs: { title: "Observability", order: 1, crossCutting: true },
            edge: { title: "Edge", order: 2 },
          },
          nodes: {
            c: { kind: "component", summary: "c", layer: "core" },
            e: { kind: "component", summary: "e", layer: "edge" },
            j: { kind: "store", summary: "j", layer: "logs" },
          },
          links: [
            { from: "c", to: "j", label: "log lines" },
            { from: "c", to: "e", label: "calls out" },
          ],
        },
      },
    ],
    {},
  ).blueprint;
  eq("a cross-cutting layer keeps its order", JSON.stringify(Object.keys(crossing.layers)), JSON.stringify(["core", "logs", "edge"]));
  eq("a link into a cross-cutting layer does not point outward", JSON.stringify(outwardLinks(crossing).map((link) => link.to)), JSON.stringify(["e"]));
  ok("a cross-cutting ring is drawn as a band", renderLayersSvg(layoutLayers(crossing)!, { theme: "light", icon: () => undefined }).includes("ring-1 across"));
}

done();
