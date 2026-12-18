// node-only
/**
 * @file Laying out map levels with ELK: cards do not overlap, members sit inside the focus frame,
 * edges have routes, repeated layouts are identical and unconnected levels pack into a smaller frame.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { layoutMap } from "../layout.ts";
import { mergeParts } from "../merge.ts";
import { CARD, mapScene } from "../scene.ts";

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

for (const focus of ["s", "a", "b"] as const) {
  const scene = mapScene(blueprint, focus)!;
  const layout = await layoutMap(scene);
  const boxes = scene.cards.map((card) => ({ id: card.id, ...layout.cards[card.id]! }));
  let overlaps = false;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i]!;
      const q = boxes[j]!;
      if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) overlaps = true;
    }
  }
  ok(`no two cards overlap on map.${focus}`, !overlaps);
  const frame = layout.frame!;
  ok(`map.${focus} has a frame`, frame !== undefined);
  const inside = scene.cards.filter((card) => card.role === "member").every((card) => {
    const box = layout.cards[card.id]!;
    return box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h;
  });
  ok(`every member sits inside the frame on map.${focus}`, inside);
  ok(`every edge has a route of at least two points on map.${focus}`, scene.edges.every((edge) => (layout.edges[edge.id]?.points.length ?? 0) >= 2));
}

{
  const scene = mapScene(blueprint, "s")!;
  const first = await layoutMap(scene);
  const second = await layoutMap(scene);
  eq("two layouts of the same level are identical", JSON.stringify(first), JSON.stringify(second));
}

{
  const children = Object.fromEntries(
    ["n1", "n2", "n3", "n4", "n5", "n6"].map((id) => [id, { kind: "component" as const, parent: "hub", name: id.toUpperCase(), summary: "A part" }]),
  );
  const built = mergeParts(
    { title: "Packed" },
    [
      {
        origin: { file: "model.ts" },
        part: { nodes: { hub: { kind: "system", name: "Hub", summary: "Hub" }, ...children } },
      },
    ],
    {},
  ).blueprint;
  const scene = mapScene(built, "hub")!;
  const layout = await layoutMap(scene);
  ok("a level of unconnected members has a frame", layout.frame !== undefined);
  ok("unconnected members pack narrower than six cards side by side", layout.frame!.w < 6 * CARD.width);
  ok(
    "packed members stay inside the frame",
    scene.cards.every((card) => {
      const box = layout.cards[card.id]!;
      const frame = layout.frame!;
      return box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h;
    }),
  );
}

done();
