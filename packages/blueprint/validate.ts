/**
 * @file The blueprint check rules over a merged model: what names an unknown record, what is empty
 * or invalid, and the warnings that point at a model that can be clearer. Pure: no disk.
 */
import { layerIndex } from "./layers.ts";
import type { Blueprint, Finding, FlowStep, Status } from "./types.ts";

/** One rule's severity and what it reports. */
export type RuleInfo = {
  severity: "error" | "warning";
  description: string;
};

/**
 * Every rule name the merge, the load and the check emit, with its severity and description. A
 * rule is a known name for `--rules` only when it appears here.
 */
export const RULES: Record<string, RuleInfo> = {
  "invalid-id": { severity: "error", description: "a record id that is not letters, digits, underscores, dots or dashes, starting with a letter or digit" },
  "duplicate-id": { severity: "error", description: "a record id defined more than once for the same record type; the first definition wins" },
  "unknown-ref": { severity: "error", description: "a reference to a record id that does not exist, or an annotation or note for an unknown node" },
  "parent-cycle": { severity: "error", description: "a node whose parent chain loops back to itself; the cycle is broken and the node treated as a root" },
  "invalid-value": { severity: "error", description: "a kind, status, field key, cardinality or field ref that the model does not allow" },
  empty: { severity: "error", description: "a flow, frame, branch, machine or tour with no steps or states, or a message or note with empty text" },
  "machine-initial": { severity: "error", description: "a machine whose initial state is not one of its states" },
  "missing-summary": { severity: "warning", description: "a node other than an entity with no summary" },
  "source-missing": { severity: "warning", description: "a node source path that does not exist under the project" },
  crowded: { severity: "warning", description: "more than twelve roots or more than twelve children on one node; group them under a group node" },
  "status-order": { severity: "warning", description: "a node less advanced than its parent, or a built link whose end is not built" },
  "state-unreachable": { severity: "warning", description: "a machine state not reachable from the initial state through transitions" },
  unused: { severity: "warning", description: "a zone or milestone that no node, link or flow names" },
  "self-link": { severity: "warning", description: "a link whose from and to are the same node" },
  "layer-direction": { severity: "warning", description: "with dependencyRule \"check\", a link from a node in an inner layer to one in an outer layer" },
  load: { severity: "error", description: "a blueprint file, part or source that could not be loaded" },
};

const NODE_KINDS: readonly string[] = ["person", "external", "system", "container", "component", "store", "entity", "group"];
const STATUSES: readonly string[] = ["built", "building", "next", "decided", "later", "retired"];
const LINK_KINDS: readonly string[] = ["uses", "calls", "reads", "writes", "sends", "depends"];
const DECISION_STATUSES: readonly string[] = ["proposed", "accepted", "superseded"];
const MILESTONE_STATUSES: readonly string[] = ["done", "active", "next", "later"];
const FRAME_KINDS: readonly string[] = ["opt", "loop", "alt", "par"];
const FIELD_KEYS: readonly string[] = ["pk", "fk"];
const CARDINALITY = /^(\d+|\*|\d+\.\.(\d+|\*))$/;
const RANK: Record<Status, number> = { built: 0, building: 1, decided: 2, next: 3, later: 4, retired: 5 };
const INHERITED: readonly string[] = ["next", "decided", "later", "retired"];

type Options = {
  exists?: (path: string) => boolean;
};

const rankOf = (status: string): number | undefined => {
  if (status in RANK) return RANK[status as Status];
  return undefined;
};

const walkSteps = (steps: FlowStep[], visit: (step: FlowStep) => void): void => {
  if (!Array.isArray(steps)) return;
  for (const step of steps) {
    visit(step);
    if ("frame" in step) {
      if ("steps" in step && Array.isArray(step.steps)) walkSteps(step.steps, visit);
      if ("branches" in step && Array.isArray(step.branches)) {
        for (const branch of step.branches) if (Array.isArray(branch.steps)) walkSteps(branch.steps, visit);
      }
    }
  }
};

/**
 * Check a merged blueprint against the model's rules.
 *
 * @param blueprint The merged model to check.
 * @param options `exists` answers whether a node source path exists under the project; without it
 *                the `source-missing` rule is skipped.
 * @returns Every finding, in a deterministic order.
 */
export const validateBlueprint = (blueprint: Blueprint, options: Options = {}): Finding[] => {
  const findings: Finding[] = [];
  const error = (rule: string, message: string, at?: string, id?: string): void => {
    findings.push({ rule, severity: "error", message, ...(at !== undefined ? { at } : {}), ...(id !== undefined ? { id } : {}) });
  };
  const warn = (rule: string, message: string, at?: string, id?: string): void => {
    findings.push({ rule, severity: "warning", message, ...(at !== undefined ? { at } : {}), ...(id !== undefined ? { id } : {}) });
  };

  const nodes = blueprint.nodes;
  const links = blueprint.links;
  const flows = blueprint.flows;
  const machines = blueprint.machines;
  const zones = blueprint.zones;
  const decisions = blueprint.decisions;
  const milestones = blueprint.milestones;
  const tours = blueprint.tours;

  const namedZones = new Set<string>();
  const namedMilestones = new Set<string>();
  for (const node of Object.values(nodes)) {
    for (const zone of Array.isArray(node.zones) ? node.zones : []) namedZones.add(zone);
    if (node.milestone !== undefined) namedMilestones.add(node.milestone);
  }
  for (const link of links) if (link.milestone !== undefined) namedMilestones.add(link.milestone);
  for (const flow of Object.values(flows)) if (flow.milestone !== undefined) namedMilestones.add(flow.milestone);

  for (const [id, node] of Object.entries(nodes)) {
    const at = node.origin.file;
    if (!NODE_KINDS.includes(node.kind)) error("invalid-value", `node "${id}" has unknown kind "${String(node.kind)}"`, at, id);
    if (!STATUSES.includes(node.status)) error("invalid-value", `node "${id}" has unknown status "${String(node.status)}"`, at, id);
    if (node.kind !== "entity" && (node.summary === undefined || node.summary.trim() === "")) {
      warn("missing-summary", `node "${id}" has no summary`, at, id);
    }
    for (const field of Array.isArray(node.fields) ? node.fields : []) {
      if (field.key !== undefined && !FIELD_KEYS.includes(field.key)) {
        error("invalid-value", `field "${field.name}" of node "${id}" has key "${String(field.key)}"; only pk and fk are allowed`, at, id);
      }
      if (field.cardinality !== undefined && !CARDINALITY.test(field.cardinality)) {
        error("invalid-value", `field "${field.name}" of node "${id}" has cardinality "${field.cardinality}"`, at, id);
      }
      if (field.ref !== undefined) {
        const target = nodes[field.ref];
        if (!target) error("unknown-ref", `field "${field.name}" of node "${id}" refs unknown entity "${field.ref}"`, at, id);
        else if (target.kind !== "entity") {
          error("invalid-value", `field "${field.name}" of node "${id}" refs "${field.ref}", whose kind is "${String(target.kind)}", not entity`, at, id);
        }
      }
    }
    if (node.milestone !== undefined && !milestones[node.milestone]) {
      error("unknown-ref", `node "${id}" names unknown milestone "${node.milestone}"`, at, id);
    }
    for (const zone of Array.isArray(node.zones) ? node.zones : []) {
      if (!zones[zone]) error("unknown-ref", `node "${id}" names unknown zone "${zone}"`, at, id);
    }
    if (node.layer !== undefined && !blueprint.layers[node.layer] && (node.parent === undefined || nodes[node.parent]?.layer !== node.layer)) {
      error("unknown-ref", `node "${id}" names unknown layer "${node.layer}"`, at, id);
    }
    if (node.side !== undefined && node.side !== "driving" && node.side !== "driven") {
      error("invalid-value", `node "${id}" has side "${String(node.side)}"; use driving or driven`, at, id);
    }
    if (options.exists) {
      for (const path of Array.isArray(node.source) ? node.source : []) {
        if (!options.exists(path)) warn("source-missing", `node "${id}" source "${path}" does not exist`, at, id);
      }
    }
    const children = Array.isArray(node.children) ? node.children : [];
    if (children.length > 12) {
      warn("crowded", `node "${id}" has ${children.length} children; group them under a \`group\` node`, at, id);
    }
    if (node.parent !== undefined) {
      const parent = nodes[node.parent];
      if (parent && INHERITED.includes(parent.status)) {
        const parentRank = rankOf(parent.status);
        const nodeRank = rankOf(node.status);
        if (parentRank !== undefined && nodeRank !== undefined && nodeRank < parentRank) {
          warn("status-order", `node "${id}" is ${node.status} under parent "${parent.id}" which is ${parent.status}`, at, id);
        }
      }
    }
  }

  if (Array.isArray(blueprint.roots) && blueprint.roots.length > 12) {
    warn("crowded", `blueprint has ${blueprint.roots.length} roots; group them under a \`group\` node`);
  }

  for (const link of links) {
    const at = link.origin.file;
    if (!nodes[link.from]) error("unknown-ref", `link "${link.id}" starts at unknown node "${link.from}"`, at, link.id);
    if (!nodes[link.to]) error("unknown-ref", `link "${link.id}" ends at unknown node "${link.to}"`, at, link.id);
    if (!LINK_KINDS.includes(link.kind)) error("invalid-value", `link "${link.id}" has unknown kind "${String(link.kind)}"`, at, link.id);
    if (!STATUSES.includes(link.status)) error("invalid-value", `link "${link.id}" has unknown status "${String(link.status)}"`, at, link.id);
    if (link.milestone !== undefined && !milestones[link.milestone]) {
      error("unknown-ref", `link "${link.id}" names unknown milestone "${link.milestone}"`, at, link.id);
    }
    if (link.status === "built") {
      const ends: string[] = [];
      if (nodes[link.from]) ends.push(link.from);
      if (nodes[link.to]) ends.push(link.to);
      if (ends.some((id) => nodes[id].status !== "built")) {
        warn("status-order", `link "${link.id}" is built but an end is not built`, at, link.id);
      }
    }
    if (blueprint.dependencyRule === "check") {
      const from = layerIndex(blueprint, nodes[link.from]);
      const to = layerIndex(blueprint, nodes[link.to]);
      if (from >= 0 && to >= 0 && from < to) {
        warn("layer-direction", `link "${link.id}" points outward, from layer "${nodes[link.from]!.layer}" to "${nodes[link.to]!.layer}"`, at, link.id);
      }
    }
    if (link.from === link.to) warn("self-link", `link "${link.id}" links node "${link.from}" to itself`, at, link.id);
  }

  for (const [id, flow] of Object.entries(flows)) {
    const at = flow.origin.file;
    if (!STATUSES.includes(flow.status)) error("invalid-value", `flow "${id}" has unknown status "${String(flow.status)}"`, at, id);
    if (flow.milestone !== undefined && !milestones[flow.milestone]) {
      error("unknown-ref", `flow "${id}" names unknown milestone "${flow.milestone}"`, at, id);
    }
    const steps = Array.isArray(flow.steps) ? flow.steps : [];
    if (steps.length === 0) error("empty", `flow "${id}" has no steps`, at, id);
    walkSteps(steps, (step) => {
      if ("text" in step) {
        if (typeof step.text !== "string" || step.text.trim() === "") error("empty", `flow "${id}" has a message with empty text`, at, id);
        if (!nodes[step.from]) error("unknown-ref", `flow "${id}" message names unknown node "${step.from}"`, at, id);
        if (!nodes[step.to]) error("unknown-ref", `flow "${id}" message names unknown node "${step.to}"`, at, id);
        return;
      }
      if ("note" in step) {
        if (typeof step.note !== "string" || step.note.trim() === "") error("empty", `flow "${id}" has a note with empty text`, at, id);
        const over = Array.isArray(step.over) ? step.over : [step.over];
        for (const nodeId of over) {
          if (!nodes[nodeId]) error("unknown-ref", `flow "${id}" note is over unknown node "${nodeId}"`, at, id);
        }
        return;
      }
      if ("frame" in step) {
        if (!FRAME_KINDS.includes(step.frame)) {
          error("invalid-value", `flow "${id}" has a frame of unknown kind "${String(step.frame)}"`, at, id);
        }
        if (step.frame === "opt" || step.frame === "loop") {
          const inner = "steps" in step && Array.isArray(step.steps) ? step.steps : [];
          if (inner.length === 0) error("empty", `flow "${id}" has an empty ${step.frame} frame`, at, id);
        } else if (step.frame === "alt" || step.frame === "par") {
          const branches = "branches" in step && Array.isArray(step.branches) ? step.branches : [];
          if (branches.length === 0) error("empty", `flow "${id}" has an empty ${step.frame} frame`, at, id);
          for (const branch of branches) {
            if (!Array.isArray(branch.steps) || branch.steps.length === 0) {
              error("empty", `flow "${id}" has an empty branch in a ${step.frame} frame`, at, id);
            }
          }
        }
      }
    });
  }

  for (const [id, machine] of Object.entries(machines)) {
    const at = machine.origin.file;
    const states = Array.isArray(machine.states) ? machine.states : [];
    const stateIds = new Set(states.map((state) => state.id));
    if (states.length === 0) error("empty", `machine "${id}" has no states`, at, id);
    if (machine.of !== undefined && !nodes[machine.of]) {
      error("unknown-ref", `machine "${id}" is of unknown node "${machine.of}"`, at, id);
    }
    if (!stateIds.has(machine.initial)) {
      error("unknown-ref", `machine "${id}" initial "${machine.initial}" is not a state`, at, id);
      error("machine-initial", `machine "${id}" initial "${machine.initial}" is not one of its states`, at, id);
    }
    const transitions = Array.isArray(machine.transitions) ? machine.transitions : [];
    for (const transition of transitions) {
      if (!stateIds.has(transition.from)) {
        error("unknown-ref", `machine "${id}" transition from unknown state "${transition.from}"`, at, id);
      }
      if (!stateIds.has(transition.to)) {
        error("unknown-ref", `machine "${id}" transition to unknown state "${transition.to}"`, at, id);
      }
    }
    const reached = new Set<string>();
    if (stateIds.has(machine.initial)) reached.add(machine.initial);
    let changed = true;
    while (changed) {
      changed = false;
      for (const transition of transitions) {
        if (reached.has(transition.from) && stateIds.has(transition.to) && !reached.has(transition.to)) {
          reached.add(transition.to);
          changed = true;
        }
      }
    }
    for (const state of states) {
      if (!reached.has(state.id)) {
        warn("state-unreachable", `state "${state.id}" of machine "${id}" is not reachable from initial "${machine.initial}"`, at, id);
      }
    }
  }

  for (const [id, zone] of Object.entries(zones)) {
    if (!namedZones.has(id)) warn("unused", `zone "${id}" is not named by any node`, zone.origin.file, id);
  }

  for (const [id, decision] of Object.entries(decisions)) {
    const at = decision.origin.file;
    if (!DECISION_STATUSES.includes(decision.status)) {
      error("invalid-value", `decision "${id}" has unknown status "${String(decision.status)}"`, at, id);
    }
    for (const nodeId of Array.isArray(decision.affects) ? decision.affects : []) {
      if (!nodes[nodeId]) error("unknown-ref", `decision "${id}" affects unknown node "${nodeId}"`, at, id);
    }
    if (decision.supersedes !== undefined && !decisions[decision.supersedes]) {
      error("unknown-ref", `decision "${id}" supersedes unknown decision "${decision.supersedes}"`, at, id);
    }
  }

  for (const [id, milestone] of Object.entries(milestones)) {
    if (!MILESTONE_STATUSES.includes(milestone.status)) {
      error("invalid-value", `milestone "${id}" has unknown status "${String(milestone.status)}"`, milestone.origin.file, id);
    }
    if (!namedMilestones.has(id)) {
      warn("unused", `milestone "${id}" is not named by any node, link or flow`, milestone.origin.file, id);
    }
  }

  for (const [id, tour] of Object.entries(tours)) {
    const at = tour.origin.file;
    const steps = Array.isArray(tour.steps) ? tour.steps : [];
    if (steps.length === 0) error("empty", `tour "${id}" has no steps`, at, id);
    for (const step of steps) {
      if (step.focus !== undefined && !nodes[step.focus]) {
        error("unknown-ref", `tour "${id}" step focuses unknown node "${step.focus}"`, at, id);
      }
      for (const nodeId of Array.isArray(step.highlight) ? step.highlight : []) {
        if (!nodes[nodeId]) error("unknown-ref", `tour "${id}" step highlights unknown node "${nodeId}"`, at, id);
      }
      if (step.flow !== undefined && !flows[step.flow]) {
        error("unknown-ref", `tour "${id}" step names unknown flow "${step.flow}"`, at, id);
      }
      if (step.machine !== undefined && !machines[step.machine]) {
        error("unknown-ref", `tour "${id}" step names unknown machine "${step.machine}"`, at, id);
      }
    }
  }

  return findings;
};
