/**
 * @file Drawing a placed map level: one group per card, the header unless bare, the `bp` class,
 * two different palettes, escaped text and the planned class on a next node.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import type { MapLayout } from "../layout.ts";
import { mergeParts } from "../merge.ts";
import { mapScene } from "../scene.ts";
import { KIND_ICONS, renderMapSvg } from "../svg.ts";

const merged = mergeParts(
  { title: "Drawn" },
  [
    {
      origin: { file: "model.ts" },
      part: {
        nodes: {
          app: { kind: "system", name: "App", summary: "The app" },
          service: { kind: "component", parent: "app", name: "Service", summary: "A service" },
          later: { kind: "component", parent: "app", name: "A <&> B", summary: "x < y & z > q", status: "next" },
          data: { kind: "store", parent: "app", name: "Data", summary: "A store" },
        },
        links: [{ from: "service", to: "data", label: "reads" }],
      },
    },
  ],
  {},
);
const blueprint = merged.blueprint;
const scene = mapScene(blueprint, "app")!;
const layout: MapLayout = {
  scene,
  w: 520,
  h: 340,
  frame: { x: 20, y: 20, w: 480, h: 300 },
  cards: Object.fromEntries(
    scene.cards.map((card, index) => [card.id, { x: 40 + index * 140, y: 80, w: card.w, h: card.h }]),
  ),
  edges: Object.fromEntries(
    scene.edges.map((edge, index) => [
      edge.id,
      {
        points: [
          { x: 100, y: 100 + index * 20 },
          { x: 300, y: 100 + index * 20 },
        ],
        curved: false,
        ...(edge.label ? { label: { x: 160, y: 80 + index * 20, w: edge.labelW, h: edge.labelH } } : {}),
      },
    ]),
  ),
};

const icon = (name: string): string | undefined => KIND_ICONS.store === name ? "<path d=\"M0 0\"/>" : undefined;
const light = renderMapSvg(layout, { theme: "light", icon });
const dark = renderMapSvg(layout, { theme: "dark", icon });
const bare = renderMapSvg(layout, { theme: "light", icon, bare: true });

const count = (text: string, needle: string): number => text.split(needle).length - 1;
for (const card of scene.cards) {
  eq(`the card ${card.id} has one group`, String(count(light, `data-id="${card.id}"`)), "1");
}

ok("the SVG has the header's title and class", light.includes(`<svg xmlns="http://www.w3.org/2000/svg" class="bp"`) && /<text class="title"[^>]*>App<\/text>/.test(light));
ok("bare leaves the title out", !bare.includes(`class="title"`));
ok("dark uses a different palette from light", light.includes("--bg:#f6f7f9") && dark.includes("--bg:#0d1015") && light !== dark);
ok("text with <&> is escaped", light.includes("A &lt;&amp;&gt; B") && light.includes("x &lt; y &amp; z &gt; q") && !light.includes("A <&> B"));
ok("a next node carries the planned class", /<g class="node[^"]*planned[^"]*" data-id="later"/.test(light));

done();
