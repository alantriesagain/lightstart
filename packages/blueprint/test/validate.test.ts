/**
 * @file The blueprint check rules: every error and warning has a small case that fires it, and a
 * clean model has no findings.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { mergeParts } from "../merge.ts";
import { RULES, validateBlueprint } from "../validate.ts";
import type {
  DecisionStatus,
  Finding,
  FlowStep,
  LinkKind,
  MilestoneStatus,
  NodeInput,
  NodeKind,
  PartInput,
  Status,
} from "../types.ts";

const run = (part: PartInput, options: { exists?: (path: string) => boolean } = {}): { findings: Finding[] } => {
  const merged = mergeParts({ title: "Demo" }, [{ origin: { file: "p.ts" }, part }], {});
  return { findings: validateBlueprint(merged.blueprint, options) };
};

const only = (findings: Finding[], rule: string): Finding[] => findings.filter((finding) => finding.rule === rule);

{
  const clean: PartInput = {
    nodes: {
      sys: { kind: "system", summary: "The system", zone: "core", milestone: "m1" },
      comp: { kind: "component", parent: "sys", summary: "A component" },
      User: { kind: "entity", fields: [{ name: "id", type: "string", key: "pk" }] },
    },
    links: [{ from: "sys", to: "comp", label: "uses" }],
    flows: { f: { title: "Flow", steps: [{ from: "sys", to: "comp", text: "hello" }] } },
    machines: { life: { title: "Life", of: "sys", states: ["idle", "done"], initial: "idle", transitions: [{ from: "idle", to: "done", on: "go" }] } },
    zones: { core: { title: "Core" } },
    decisions: { d: { title: "Pick", choice: "A", affects: ["sys"] } },
    milestones: { m1: { title: "First" } },
    tours: { t: { title: "Tour", steps: [{ title: "Stop", text: "Look", focus: "sys" }] } },
  };
  eq("a clean model has no findings", JSON.stringify(run(clean).findings), "[]");
  ok("RULES covers every checked rule", ["invalid-value", "unknown-ref", "empty", "machine-initial", "missing-summary", "source-missing", "crowded", "status-order", "state-unreachable", "unused", "self-link", "layer-direction"].every((rule) => rule in RULES));
}

{
  const part: PartInput = {
    nodes: {
      system: {
        kind: "system",
        summary: "System",
        fields: [
          { name: "ok", key: "unique" as unknown as "pk" },
          { name: "card", cardinality: "many" },
          { name: "ref", ref: "ent" },
        ],
      },
      ent: { kind: "entity", fields: [{ name: "id", key: "pk" }, { name: "sysRef", ref: "system" }] },
      bad: { kind: "banana" as unknown as NodeKind, summary: "Bad", status: "weird" as unknown as Status },
    },
    links: [{ from: "system", to: "ent", kind: "flies" as unknown as LinkKind }],
    flows: { f: { title: "F", steps: [{ frame: "nope" as unknown as "opt", steps: [] } as unknown as FlowStep] } },
    decisions: { d: { title: "D", choice: "C", status: "maybe" as unknown as DecisionStatus } },
    milestones: { m: { title: "M", status: "soon" as unknown as MilestoneStatus } },
  };
  const invalid = only(run(part).findings, "invalid-value");
  eq("invalid-value fires for every invalid kind, status, key, cardinality and ref", String(invalid.length), "9");
  ok("invalid-value findings are errors", invalid.every((finding) => finding.severity === "error"));
}

{
  const part: PartInput = {
    nodes: {
      a: {
        kind: "system",
        summary: "A",
        milestone: "ghost",
        zone: "ghost",
        fields: [{ name: "ref", ref: "ghost" }],
      },
    },
    links: [{ from: "a", to: "ghost" }],
    flows: {
      f: {
        title: "F",
        steps: [
          { from: "a", to: "ghost", text: "hi" },
          { note: "note", over: "ghost" },
        ],
      },
    },
    machines: { m: { title: "M", of: "ghost", states: ["s"], initial: "s", transitions: [{ from: "s", to: "ghost" }] } },
    decisions: { d: { title: "D", choice: "C", affects: ["ghost"], supersedes: "ghost" } },
    tours: { t: { title: "T", steps: [{ title: "Step", text: "Text", focus: "ghost", highlight: ["ghost"], flow: "ghost", machine: "ghost" }] } },
  };
  const findings = run(part).findings;
  eq("unknown-ref fires for every unknown reference", String(only(findings, "unknown-ref").length), "14");
  ok("every finding in the fixture is unknown-ref", findings.every((finding) => finding.rule === "unknown-ref" && finding.severity === "error"));
}

{
  const part: PartInput = {
    nodes: { a: { kind: "system", summary: "A" }, b: { kind: "system", summary: "B" } },
    flows: {
      f0: { title: "F0", steps: [] },
      f1: { title: "F1", steps: [{ frame: "opt", steps: [] }] },
      f2: { title: "F2", steps: [{ frame: "alt", branches: [] }] },
      f3: { title: "F3", steps: [{ frame: "alt", branches: [{ steps: [] }] }] },
      f4: { title: "F4", steps: [{ from: "a", to: "b", text: "  " }] },
      f5: { title: "F5", steps: [{ note: "", over: "a" }] },
    },
    machines: { m: { title: "M", states: [], initial: "x", transitions: [] } },
    tours: { t: { title: "T", steps: [] } },
  };
  eq("empty fires for an empty flow, frame, branch, message, note, machine and tour", String(only(run(part).findings, "empty").length), "8");
}

{
  const part: PartInput = { machines: { m: { title: "M", states: ["a"], initial: "b", transitions: [] } } };
  const findings = only(run(part).findings, "machine-initial");
  eq("machine-initial fires when initial is not a state", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["error","m"]]');
}

{
  const part: PartInput = {
    nodes: {
      sys: { kind: "system" },
      User: { kind: "entity" },
    },
  };
  const findings = only(run(part).findings, "missing-summary");
  eq("missing-summary fires for a non-entity node and not an entity", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["warning","sys"]]');
}

{
  const part: PartInput = { nodes: { a: { kind: "system", summary: "A", source: ["src/present.ts", "src/missing.ts"] } } };
  const withExists = only(run(part, { exists: (path) => path === "src/present.ts" }).findings, "source-missing");
  eq("source-missing fires for a missing path", JSON.stringify(withExists.map((finding) => [finding.severity, finding.id])), '[["warning","a"]]');
  eq("source-missing is skipped without exists", JSON.stringify(only(run(part).findings, "source-missing")), "[]");
}

{
  const roots: Record<string, NodeInput> = {};
  for (let i = 0; i < 13; i++) roots[`n${i}`] = { kind: "system", summary: "S" };
  const rootFindings = only(run({ nodes: roots }).findings, "crowded");
  eq("crowded fires for more than twelve roots", String(rootFindings.length), "1");
  ok("the crowded message names a group node", (rootFindings[0]?.message ?? "").includes("group them under a `group` node"));

  const children: Record<string, NodeInput> = { parent: { kind: "system", summary: "P" } };
  for (let i = 0; i < 13; i++) children[`c${i}`] = { kind: "component", parent: "parent", summary: "C" };
  const childFindings = only(run({ nodes: children }).findings, "crowded");
  eq("crowded fires for a node with more than twelve children", JSON.stringify(childFindings.map((finding) => finding.id)), '["parent"]');
}

{
  const part: PartInput = {
    nodes: {
      parent: { kind: "system", summary: "P", status: "next" },
      child: { kind: "component", parent: "parent", summary: "C", status: "built" },
    },
    links: [{ from: "child", to: "parent", id: "l", status: "built" }],
  };
  const ids = only(run(part).findings, "status-order").map((finding) => finding.id);
  eq("status-order fires for a child below its parent and a built link over a next end", JSON.stringify(ids), '["child","l"]');
}

{
  const part: PartInput = {
    machines: {
      m: {
        title: "M",
        states: ["a", "b", "c"],
        initial: "a",
        transitions: [{ from: "a", to: "b" }],
      },
    },
  };
  const findings = only(run(part).findings, "state-unreachable");
  eq("state-unreachable fires for a state no transition reaches", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["warning","m"]]');
  ok("the unreachable finding names the state", (findings[0]?.message ?? "").includes("c"));
}

{
  const part: PartInput = {
    nodes: { a: { kind: "system", summary: "A", zone: "used", milestone: "used" } },
    zones: { used: { title: "Used" }, z: { title: "Unused" } },
    milestones: { used: { title: "Used" }, m: { title: "Unused" } },
  };
  const findings = only(run(part).findings, "unused");
  eq("unused fires for an unnamed zone and milestone", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["warning","z"],["warning","m"]]');
}

{
  const part: PartInput = {
    nodes: { a: { kind: "system", summary: "A" } },
    links: [{ from: "a", to: "a", id: "self" }],
  };
  const findings = only(run(part).findings, "self-link");
  eq("self-link fires for a link from a node to itself", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["warning","self"]]');
}

{
  const part: PartInput = {
    nodes: { a: { kind: "system", summary: "A", layer: "ghost" } },
  };
  const findings = only(run(part).findings, "unknown-ref");
  eq("an unknown layer is unknown-ref", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["error","a"]]');
  ok("the message names the unknown layer", (findings[0]?.message ?? "").includes("ghost"));
}

{
  const part: PartInput = {
    nodes: { a: { kind: "system", summary: "A", side: "sideways" as unknown as "driving" } },
  };
  const findings = only(run(part).findings, "invalid-value");
  eq("an invalid side is invalid-value", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["error","a"]]');
}

{
  const make = (dependencyRule?: "show" | "check") => {
    const merged = mergeParts(
      { title: "Demo", ...(dependencyRule !== undefined ? { dependencyRule } : {}) },
      [
        {
          origin: { file: "p.ts" },
          part: {
            nodes: {
              inner: { kind: "component", summary: "Inner", layer: "core" },
              outer: { kind: "component", summary: "Outer", layer: "edge" },
              same: { kind: "component", summary: "Same", layer: "core" },
            },
            layers: { core: { title: "Core", order: 0 }, edge: { title: "Edge", order: 1 } },
            links: [
              { from: "inner", to: "outer", id: "out" },
              { from: "outer", to: "inner", id: "in" },
              { from: "inner", to: "same", id: "same" },
            ],
          },
        },
      ],
      {},
    );
    return validateBlueprint(merged.blueprint);
  };
  eq("layer-direction does not fire by default", JSON.stringify(only(make(), "layer-direction")), "[]");
  eq("layer-direction fires only for an outward link when dependencyRule is check", JSON.stringify(only(make("show"), "layer-direction")), "[]");
  const findings = only(make("check"), "layer-direction");
  eq("layer-direction fires as a warning on the outward link", JSON.stringify(findings.map((finding) => [finding.severity, finding.id])), '[["warning","out"]]');
}

done();
