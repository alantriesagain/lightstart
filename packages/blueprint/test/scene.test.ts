/**
 * @file Map levels: which nodes are shown, how links roll up to the visible cards, neighbours,
 * two-way merged edges, context edges, reversed flags, aggregated labels and unknown focuses.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { mergeParts } from "../merge.ts";
import { mapScene, mapViews } from "../scene.ts";
import type { LinkInput } from "../types.ts";

const merged = mergeParts(
  { title: "Small" },
  [
    {
      origin: { file: "model.ts" },
      part: {
        nodes: {
          person: { kind: "person", name: "Person", summary: "A person" },
          s: { kind: "system", name: "System", summary: "The system" },
          a: { kind: "container", parent: "s", name: "A", summary: "Container A" },
          b: { kind: "container", parent: "s", name: "B", summary: "Container B" },
          a1: { kind: "component", parent: "a", name: "A1", summary: "Component A1" },
          b1: { kind: "component", parent: "b", name: "B1", summary: "Component B1" },
          x: { kind: "external", name: "X", summary: "External X" },
        },
        links: [
          { from: "a1", to: "b1", label: "calls" },
          { from: "b1", to: "x", label: "sends" },
          { from: "person", to: "a", label: "uses" },
          { from: "b", to: "a1", label: "reads" },
        ],
      },
    },
  ],
  {},
);
const blueprint = merged.blueprint;

eq("mapViews lists the top then each node with children in tree order", JSON.stringify(mapViews(blueprint)), JSON.stringify(["map", "map.s", "map.a", "map.b"]));

const top = mapScene(blueprint);
ok("the top level exists", top !== null);
{
  const scene = top!;
  eq("the top level has the roots as members", JSON.stringify(scene.cards.filter((card) => card.role === "member").map((card) => card.id)), JSON.stringify(["person", "s", "x"]));
  eq("a link within the same rolled-up card is dropped", JSON.stringify(scene.edges.map((edge) => `${edge.from}->${edge.to}`)), JSON.stringify(["s->x", "person->s"]));
  const person = scene.edges.find((edge) => edge.id === "person->s")!;
  const out = scene.edges.find((edge) => edge.id === "s->x")!;
  eq("rolled-up labels keep one link's label", JSON.stringify([person.label, out.label]), JSON.stringify(["uses", "sends"]));
  ok("member-to-member edges are not context and not both ways", !person.context && !person.both && !out.context && !out.both);
}

{
  const scene = mapScene(blueprint, "s")!;
  ok("a node with children has a level", scene !== null);
  eq("the focus level has the children as members", JSON.stringify(scene.cards.filter((card) => card.role === "member").map((card) => card.id)), JSON.stringify(["a", "b"]));
  eq("outside nodes talking to the level become neighbours", JSON.stringify(scene.cards.filter((card) => card.role === "neighbor").map((card) => card.id)), JSON.stringify(["x", "person"]));
  eq("edges are rolled up to the members and neighbours", JSON.stringify(scene.edges.map((edge) => edge.id)), JSON.stringify(["a->b", "b->x", "person->a"]));

  const mergedEdge = scene.edges.find((edge) => edge.id === "a->b")!;
  eq("a link between descendants rolls into the member edge", JSON.stringify(mergedEdge.links.map((link) => `${link.from}->${link.to}`)), JSON.stringify(["a1->b1", "b->a1"]));
  ok("links both ways merge into one edge marked both", mergedEdge.both);
  eq("a merged edge with different labels takes the first plus a count", mergedEdge.label, "calls +1");

  const toX = scene.edges.find((edge) => edge.id === "b->x")!;
  const fromPerson = scene.edges.find((edge) => edge.id === "person->a")!;
  ok("edges touching a neighbour or the frame are context edges", toX.context && fromPerson.context);
  ok("context edges have an empty label", toX.label === "" && fromPerson.label === "" && toX.labelW === 0 && fromPerson.labelW === 0);

  eq("a neighbour with only inward links is not reversed", String(fromPerson.reversed), "false");
  eq("a neighbour with only outward links is not reversed", String(toX.reversed), "false");
}

eq("mapScene answers null for an unknown focus", String(mapScene(blueprint, "nope")), "null");
eq("mapScene answers null for a leaf", String(mapScene(blueprint, "a1")), "null");

const labels = (links: LinkInput[]): string => {
  const built = mergeParts(
    { title: "Labels" },
    [
      {
        origin: { file: "model.ts" },
        part: {
          nodes: {
            s: { kind: "system", name: "S", summary: "S" },
            a: { kind: "container", parent: "s", name: "A", summary: "A" },
            b: { kind: "container", parent: "s", name: "B", summary: "B" },
            a1: { kind: "component", parent: "a", name: "A1", summary: "A1" },
            b1: { kind: "component", parent: "b", name: "B1", summary: "B1" },
          },
          links,
        },
      },
    ],
    {},
  ).blueprint;
  const scene = mapScene(built, "s")!;
  return scene.edges.find((edge) => edge.from === "a" && edge.to === "b")?.label ?? "";
};

eq("one link keeps its label", labels([{ from: "a1", to: "b1", label: "calls" }]), "calls");
eq("the same label on several links carries a count", labels([{ from: "a1", to: "b1", label: "calls" }, { from: "b", to: "a1", label: "calls" }]), "calls ×2");
eq("different labels take the first plus a count", labels([{ from: "a1", to: "b1", label: "calls" }, { from: "b", to: "a1", label: "reads" }]), "calls +1");
eq("links with no label count the links", labels([{ from: "a1", to: "b1" }, { from: "b", to: "a1" }]), "2 links");

done();
