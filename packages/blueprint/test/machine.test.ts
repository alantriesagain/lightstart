// node-only
/**
 * @file State machines laid out with ELK: unknown transitions are left out, states do not
 * overlap, the start dot leads into the initial state, transition labels are short and the SVG
 * marks final states with a ring.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { layoutMachine, renderMachineSvg, transitionLabel, transitionText } from "../machine.ts";
import { mergeParts } from "../merge.ts";
import { measure } from "../text.ts";

const { blueprint } = mergeParts(
  { title: "Machines" },
  [
    {
      origin: { file: "model.ts" },
      part: {
        machines: {
          order: {
            title: "Order lifecycle",
            states: ["draft", "open", { id: "done", label: "Done", final: true }],
            initial: "draft",
            transitions: [
              { from: "draft", to: "open", on: "submit" },
              { from: "open", to: "done", on: "ship" },
              { from: "draft", to: "ghost", on: "oops" },
            ],
          },
        },
      },
    },
  ],
  {},
);

const layout = (await layoutMachine(blueprint, "order"))!;
ok("a machine is laid out", layout !== null);
eq("layoutMachine answers null for an unknown machine", String(await layoutMachine(blueprint, "missing")), "null");

const drawn = layout.transitions.filter((route) => route.transition !== null);
eq("the unknown transition target is left out", String(drawn.length), "2");
ok("no route names the unknown target", layout.transitions.every((route) => route.transition?.to !== "ghost"));

const boxes = Object.values(layout.states);
let overlap = false;
for (let i = 0; i < boxes.length; i++) {
  for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!;
    const b = boxes[j]!;
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlap = true;
  }
}
ok("states do not overlap", !overlap);
ok("the start dot sits left of the initial state", layout.start.x + layout.start.w / 2 < layout.states["draft"]!.x);

eq("transitionText writes the event, guard and action", transitionText({ from: "a", to: "b", on: "submit", guard: "valid", action: "save" }), "submit [valid] / save");
eq("transitionText leaves out missing parts", transitionText({ from: "a", to: "b", on: "submit", guard: "valid" }), "submit [valid]");
eq("transitionText writes an action alone", transitionText({ from: "a", to: "b", action: "save" }), "/ save");
eq("transitionLabel keeps the event and guard only", JSON.stringify(transitionLabel({ from: "a", to: "b", on: "submit", guard: "valid", action: "save" })), JSON.stringify(["submit [valid]"]));
eq("transitionLabel writes an action when it is alone", JSON.stringify(transitionLabel({ from: "a", to: "b", action: "save" })), JSON.stringify(["/ save"]));
const long = transitionLabel({
  from: "a",
  to: "b",
  on: "submit the order to the warehouse",
  guard: "all items are in stock and paid",
  action: "save",
});
ok("transitionLabel wraps to at most two lines", long.length > 0 && long.length <= 2);
ok("transitionLabel leaves the action off when there is an event or guard", !long.join(" ").includes("save"));
ok("a transition label line fits its width", long.every((line) => measure(line, { size: 11 }) <= 150));
eq("transitionLabel answers no lines without a label", JSON.stringify(transitionLabel({ from: "a", to: "b" })), "[]");

const svg = renderMachineSvg(layout, { theme: "light", icon: () => undefined }, "Order");
ok("the machine SVG marks the final state with a state ring", svg.includes('data-state="done"') && (svg.match(/class="state-ring"/g) ?? []).length === 1);

done();
