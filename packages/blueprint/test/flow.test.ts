/**
 * @file Flows drawn at a depth: lanes in order of appearance, steps numbered as written, folding
 * into shared lanes, nested frames enclosing lanes, labels fitting between lanes and SVG bars.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { flowDeepest, flowViewId, layoutFlow, renderFlowSvg } from "../flow.ts";
import type { FlowItem, FlowLayout } from "../flow.ts";
import { mergeParts } from "../merge.ts";
import { measure } from "../text.ts";
import type { FlowStep } from "../types.ts";

const steps: FlowStep[] = [
  { from: "p", to: "a1", text: "opens the bookshop and searches for a title", via: "HTTPS" },
  { from: "a1", to: "a2", text: "checks the stock", via: "rpc" },
  {
    frame: "alt",
    branches: [
      {
        label: "available",
        steps: [{ from: "a2", to: "b", text: "reserves a copy", via: "rpc" }],
      },
      {
        label: "missing",
        steps: [
          {
            frame: "loop",
            steps: [{ from: "b", to: "a1", text: "asks for a restock", reply: true }],
          },
        ],
      },
    ],
  },
  { note: "the basket holds the copy", over: "a1" },
  { from: "b", to: "b", text: "logs the order" },
];

const { blueprint } = mergeParts(
  { title: "Flows" },
  [
    {
      origin: { file: "model.ts" },
      part: {
        nodes: {
          p: { kind: "person", name: "Person", summary: "A person" },
          s: { kind: "system", name: "System", summary: "The system" },
          a: { kind: "container", parent: "s", name: "A", summary: "Container A" },
          b: { kind: "container", parent: "s", name: "B", summary: "Container B" },
          a1: { kind: "component", parent: "a", name: "A1", summary: "Component A1" },
          a2: { kind: "component", parent: "a", name: "A2", summary: "Component A2" },
        },
        flows: { f: { title: "Flow", steps } },
      },
    },
  ],
  {},
);
const flow = blueprint.flows["f"]!;
const full = layoutFlow(blueprint, "f")!;
const shallow = layoutFlow(blueprint, "f", 1)!;

const stepNumbers = (layout: FlowLayout): number[] =>
  layout.items
    .filter((item): item is Extract<FlowItem, { kind: "message" | "self" }> => item.kind === "message" || item.kind === "self")
    .map((item) => item.step);
const labelWidth = (item: Extract<FlowItem, { kind: "message" }>): number =>
  measure(`${item.step}`, { size: 10.5, weight: "bold" }) +
  6 +
  measure(item.text, { size: 12 }) +
  (item.via ? 6 + measure(item.via, { size: 10 }) : 0) +
  24;
const frames = (layout: FlowLayout): Array<Extract<FlowItem, { kind: "frame" }>> =>
  layout.items.filter((item): item is Extract<FlowItem, { kind: "frame" }> => item.kind === "frame");
const encloses = (frame: Extract<FlowItem, { kind: "frame" }>, laneX: number): boolean => frame.x1 < laneX && laneX < frame.x2;
const checkFrames = (layout: FlowLayout, label: string): void => {
  const outer = frames(layout).find((item) => item.frame === "alt");
  const inner = frames(layout).find((item) => item.frame === "loop");
  ok(`${label}: the alt and loop frames are placed`, outer !== undefined && inner !== undefined);
  if (!outer || !inner) return;
  const inside = layout.lanes.slice(1).every((lane) => encloses(outer, lane.x) && encloses(inner, lane.x));
  ok(`${label}: every frame encloses its lanes`, inside && !encloses(outer, layout.lanes[0]!.x) && !encloses(inner, layout.lanes[0]!.x));
  ok(`${label}: the inner loop sits inside the outer alt`, inner.x1 > outer.x1 && inner.x2 < outer.x2 && inner.y1 > outer.y1 && inner.y2 < outer.y2);
  const fit = layout.items
    .filter((item): item is Extract<FlowItem, { kind: "message" }> => item.kind === "message")
    .every((item) => Math.abs(layout.lanes[item.to]!.x - layout.lanes[item.from]!.x) >= labelWidth(item));
  ok(`${label}: every message label fits between its lanes`, fit);
};

eq("flowViewId names the flow view", flowViewId("f"), "flow.f");
eq("flowDeepest is the deepest participant", String(flowDeepest(blueprint, flow)), "2");
eq("a flow layout answers its view id and depth", JSON.stringify([full.id, full.depth, full.deepest]), '["flow.f",2,2]');

eq("at full depth lanes appear in order", JSON.stringify(full.lanes.map((lane) => lane.id)), JSON.stringify(["p", "a1", "a2", "b"]));
eq("at full depth no message folds", String(full.folded), "0");
eq("at full depth every message keeps its written number", JSON.stringify(stepNumbers(full)), JSON.stringify([1, 2, 3, 4, 5]));
checkFrames(full, "full depth");

eq("at depth 1 parts fold into their container", JSON.stringify(shallow.lanes.map((lane) => lane.id)), JSON.stringify(["p", "a", "b"]));
eq("at depth 1 the internal message folds", String(shallow.folded), "1");
eq("at depth 1 remaining steps keep their written numbers", JSON.stringify(stepNumbers(shallow)), JSON.stringify([1, 3, 4, 5]));
ok("at depth 1 the self message stays a self item", shallow.items.some((item) => item.kind === "self" && item.step === 5 && item.lane === 2));
checkFrames(shallow, "depth 1");

const svg = renderFlowSvg(full, { theme: "light", icon: () => undefined });
eq("the flow SVG has one lane head per lane", String((svg.match(/class="node lane-head/g) ?? []).length), String(full.lanes.length));
for (const lane of full.lanes) {
  eq(`the flow SVG names lane ${lane.id} once`, String((svg.match(new RegExp(`data-id="${lane.id}"`, "g")) ?? []).length), "1");
}
ok("the flow SVG writes every branch label in brackets", svg.includes("[available]") && svg.includes("[missing]"));

done();
