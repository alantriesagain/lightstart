/**
 * @file Merging a blueprint's parts into one model: ids, defaults, parents, annotations, status
 * inheritance, flow participants and deterministic order. Pure: no node imports and no dials.
 */
import type {
  Blueprint,
  BlueprintConfig,
  BlueprintFlow,
  BlueprintLink,
  BlueprintMachine,
  BlueprintNode,
  BlueprintState,
  DecisionInput,
  DecisionStatus,
  Field,
  Finding,
  FlowInput,
  FlowStep,
  LinkInput,
  LinkKind,
  MachineInput,
  MilestoneInput,
  MilestoneStatus,
  NodeDetails,
  NodeKind,
  Origin,
  PartInput,
  Status,
  TourInput,
  ZoneInput,
  LayerInput,
  Side,
} from "./types.ts";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

const RANK: Record<Status, number> = {
  built: 0,
  building: 1,
  decided: 2,
  next: 3,
  later: 4,
  retired: 5,
};

const INHERITED: ReadonlySet<Status> = new Set<Status>(["next", "decided", "later", "retired"]);

type RawNode = {
  id: string;
  kind: NodeKind;
  name?: string;
  summary?: string;
  tech?: string;
  status?: Status;
  milestone?: string;
  source: string[];
  tags: string[];
  zones: string[];
  icon?: string;
  layer?: string;
  side?: Side;
  parent?: string;
  fields: Field[];
  origin: Origin;
  annotatedBy: Origin[];
  children: string[];
};

type RawLink = {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: LinkKind;
  via?: string;
  status?: Status;
  milestone?: string;
  note?: string;
  origin: Origin;
};

type RawFlow = { id: string; input: FlowInput; origin: Origin };
type RawMachine = { id: string; input: MachineInput; origin: Origin };
type RawZone = { id: string; input: ZoneInput; origin: Origin };
type RawDecision = { id: string; input: DecisionInput; origin: Origin };
type RawMilestone = { id: string; input: MilestoneInput; origin: Origin };
type RawTour = { id: string; input: TourInput; origin: Origin };

type Annotation = { id: string; details: NodeDetails; origin: Origin };

const asStringList = (value: string | string[] | undefined): string[] => {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value];
};

const appendUnique = (target: string[], values: string[]): void => {
  for (const value of values) if (!target.includes(value)) target.push(value);
};

const sameOrigin = (a: Origin, b: Origin): boolean => a.file === b.file && a.source === b.source;

/**
 * Merge the parts in load order into one blueprint, applying annotations, defaults, parent links
 * and status inheritance, and collecting every problem the merge finds.
 *
 * @param config The blueprint's config, whose title, summary and site go on the model.
 * @param parts Each part with the origin of the file or source it came from.
 * @param notes The text of `blueprints/notes/<id>.md` files by node id.
 * @returns The merged blueprint and the merge findings.
 */
export const mergeParts = (
  config: BlueprintConfig,
  parts: Array<{ origin: Origin; part: PartInput }>,
  notes: Record<string, string>,
): { blueprint: Blueprint; findings: Finding[] } => {
  const findings: Finding[] = [];
  const error = (rule: string, message: string, at?: string, id?: string): void => {
    findings.push({ rule, severity: "error", message, ...(at !== undefined ? { at } : {}), ...(id !== undefined ? { id } : {}) });
  };
  const warn = (rule: string, message: string, at?: string, id?: string): void => {
    findings.push({ rule, severity: "warning", message, ...(at !== undefined ? { at } : {}), ...(id !== undefined ? { id } : {}) });
  };

  const nodes = new Map<string, RawNode>();
  const nodeOrder: string[] = [];
  const annotations: Annotation[] = [];
  const rawLinks: RawLink[] = [];
  const linkTaken = new Set<string>();
  const linkOrigins = new Map<string, Origin>();
  const rawFlows: RawFlow[] = [];
  const flowOrigins = new Map<string, Origin>();
  const rawMachines: RawMachine[] = [];
  const machineOrigins = new Map<string, Origin>();
  const rawZones: RawZone[] = [];
  const rawLayers: Array<{ id: string; input: LayerInput; origin: Origin }> = [];
  const layerOrigins = new Map<string, Origin>();
  const zoneOrigins = new Map<string, Origin>();
  const rawDecisions: RawDecision[] = [];
  const decisionOrigins = new Map<string, Origin>();
  const rawMilestones: RawMilestone[] = [];
  const milestoneOrigins = new Map<string, Origin>();
  const rawTours: RawTour[] = [];
  const tourOrigins = new Map<string, Origin>();

  const checkId = (kind: string, id: string, origin: Origin): boolean => {
    if (ID_PATTERN.test(id)) return true;
    error("invalid-id", `${kind} id "${id}" is not a valid id`, origin.file, id);
    return false;
  };

  const collect = <T>(
    kind: string,
    records: Record<string, T> | undefined,
    origin: Origin,
    origins: Map<string, Origin>,
    into: Array<{ id: string; input: T; origin: Origin }>,
  ): void => {
    for (const [id, input] of Object.entries(records ?? {})) {
      if (!checkId(kind, id, origin)) continue;
      const existing = origins.get(id);
      if (existing) {
        error("duplicate-id", `${kind} "${id}" is defined in ${existing.file} and again in ${origin.file}`, origin.file, id);
        continue;
      }
      origins.set(id, origin);
      into.push({ id, input, origin });
    }
  };

  for (const { origin, part } of parts) {
    for (const [id, input] of Object.entries(part.nodes ?? {})) {
      if (!checkId("node", id, origin)) continue;
      const existing = nodes.get(id);
      if (existing) {
        error("duplicate-id", `node "${id}" is defined in ${existing.origin.file} and again in ${origin.file}`, origin.file, id);
        continue;
      }
      const raw: RawNode = {
        id,
        kind: input.kind,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.tech !== undefined ? { tech: input.tech } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.milestone !== undefined ? { milestone: input.milestone } : {}),
        source: asStringList(input.source),
        tags: input.tags !== undefined ? [...input.tags] : [],
        zones: asStringList(input.zone),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.layer !== undefined ? { layer: input.layer } : {}),
        ...(input.side !== undefined ? { side: input.side } : {}),
        ...((input.parent ?? part.parent) !== undefined ? { parent: input.parent ?? part.parent } : {}),
        fields: input.fields !== undefined ? [...input.fields] : [],
        origin,
        annotatedBy: [],
        children: [],
      };
      nodes.set(id, raw);
      nodeOrder.push(id);
    }

    for (const input of part.links ?? []) {
      if (input.id !== undefined) {
        if (!checkId("link", input.id, origin)) continue;
        const existing = linkOrigins.get(input.id);
        if (existing) {
          error("duplicate-id", `link "${input.id}" is defined in ${existing.file} and again in ${origin.file}`, origin.file, input.id);
          continue;
        }
        linkTaken.add(input.id);
        linkOrigins.set(input.id, origin);
        rawLinks.push(linkRecord(input.id, input, origin));
      } else {
        const base = `${input.from}->${input.to}`;
        let id = base;
        if (linkTaken.has(id)) {
          let n = 2;
          while (linkTaken.has(`${base}#${n}`)) n++;
          id = `${base}#${n}`;
        }
        linkTaken.add(id);
        linkOrigins.set(id, origin);
        rawLinks.push(linkRecord(id, input, origin));
      }
    }

    collect("flow", part.flows, origin, flowOrigins, rawFlows);
    collect("machine", part.machines, origin, machineOrigins, rawMachines);
    collect("zone", part.zones, origin, zoneOrigins, rawZones);
    collect("layer", part.layers, origin, layerOrigins, rawLayers);
    collect("decision", part.decisions, origin, decisionOrigins, rawDecisions);
    collect("milestone", part.milestones, origin, milestoneOrigins, rawMilestones);
    collect("tour", part.tours, origin, tourOrigins, rawTours);

    for (const [id, details] of Object.entries(part.annotate ?? {})) {
      annotations.push({ id, details, origin });
    }
  }

  for (const annotation of annotations) {
    const node = nodes.get(annotation.id);
    if (!node) {
      error("unknown-ref", `annotate names node "${annotation.id}", which is not defined`, annotation.origin.file, annotation.id);
      continue;
    }
    const details = annotation.details;
    if (details.name !== undefined) node.name = details.name;
    if (details.summary !== undefined) node.summary = details.summary;
    if (details.tech !== undefined) node.tech = details.tech;
    if (details.status !== undefined) node.status = details.status;
    if (details.milestone !== undefined) node.milestone = details.milestone;
    if (details.icon !== undefined) node.icon = details.icon;
    if (details.layer !== undefined) node.layer = details.layer;
    if (details.side !== undefined) node.side = details.side;
    appendUnique(node.source, asStringList(details.source));
    if (details.tags !== undefined) appendUnique(node.tags, details.tags);
    appendUnique(node.zones, asStringList(details.zone));
    if (!node.annotatedBy.some((origin) => sameOrigin(origin, annotation.origin))) node.annotatedBy.push(annotation.origin);
  }

  for (const id of nodeOrder) {
    const node = nodes.get(id)!;
    if (node.parent !== undefined && !nodes.has(node.parent)) {
      error("unknown-ref", `node "${id}" names parent "${node.parent}", which is not defined`, node.origin.file, id);
      node.parent = undefined;
    }
  }

  const settled = new Set<string>();
  for (const id of nodeOrder) {
    if (settled.has(id)) continue;
    const chain: string[] = [];
    let current: string | undefined = id;
    while (current !== undefined && !settled.has(current)) {
      const at = chain.indexOf(current);
      if (at !== -1) {
        const broken = nodes.get(current)!;
        error("parent-cycle", `node "${current}" is part of a parent cycle; treating it as a root`, broken.origin.file, current);
        broken.parent = undefined;
        break;
      }
      chain.push(current);
      current = nodes.get(current)!.parent;
    }
    for (const seen of chain) settled.add(seen);
  }

  for (const id of nodeOrder) {
    const node = nodes.get(id)!;
    node.children = [];
  }
  for (const id of nodeOrder) {
    const node = nodes.get(id)!;
    if (node.parent !== undefined) nodes.get(node.parent)!.children.push(id);
  }

  const roots: string[] = [];
  for (const id of nodeOrder) {
    const node = nodes.get(id)!;
    if (node.parent === undefined) roots.push(id);
  }

  const layersOf = new Map<string, string>();
  const statuses = new Map<string, Status>();
  const depths = new Map<string, number>();
  const orderedIds: string[] = [];
  const visit = (id: string, depth: number): void => {
    const node = nodes.get(id)!;
    let status: Status;
    if (node.status !== undefined) status = node.status;
    else {
      const parent = node.parent !== undefined ? statuses.get(node.parent) : undefined;
      status = parent !== undefined && INHERITED.has(parent) ? parent : "built";
    }
    statuses.set(id, status);
    const layer = node.layer ?? (node.parent !== undefined ? layersOf.get(node.parent) : undefined);
    if (layer !== undefined) layersOf.set(id, layer);
    depths.set(id, depth);
    orderedIds.push(id);
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);

  const notesById = new Map<string, string>();
  for (const [id, text] of Object.entries(notes)) {
    if (!nodes.has(id)) {
      warn("unknown-ref", `notes file names node "${id}", which is not defined`, undefined, id);
      continue;
    }
    notesById.set(id, text.trim());
  }

  const statusOf = (id: string): Status | undefined => statuses.get(id);
  const rankOf = (status: Status | undefined): number => (status !== undefined && RANK[status] !== undefined ? RANK[status] : RANK.built);
  const maxStatus = (ids: string[]): Status => {
    let best: Status = "built";
    for (const id of ids) {
      const status = statusOf(id);
      if (status !== undefined && RANK[status] !== undefined && RANK[status] > RANK[best]) best = status;
    }
    return best;
  };

  const resultNodes: Record<string, BlueprintNode> = {};
  for (const id of orderedIds) {
    const node = nodes.get(id)!;
    const children = nodes.get(id)!.children;
    const mapped: BlueprintNode = {
      id,
      kind: node.kind,
      name: node.name ?? id,
      ...(node.summary !== undefined ? { summary: node.summary } : {}),
      ...(node.tech !== undefined ? { tech: node.tech } : {}),
      status: statuses.get(id) ?? "built",
      ...(node.milestone !== undefined ? { milestone: node.milestone } : {}),
      source: node.source,
      tags: node.tags,
      zones: node.zones,
      ...(node.icon !== undefined ? { icon: node.icon } : {}),
      ...(layersOf.has(id) ? { layer: layersOf.get(id)! } : {}),
      ...(node.side !== undefined ? { side: node.side } : {}),
      ...(node.parent !== undefined ? { parent: node.parent } : {}),
      children: children.filter((child) => statuses.has(child)),
      depth: depths.get(id) ?? 0,
      fields: node.fields,
      ...(notesById.has(id) ? { notes: notesById.get(id)! } : {}),
      origin: node.origin,
      annotatedBy: node.annotatedBy,
    };
    resultNodes[id] = mapped;
  }

  const links: BlueprintLink[] = rawLinks.map((link) => {
    const ends = [link.from, link.to].map((id) => statusOf(id)).filter((status): status is Status => status !== undefined);
    const highest = ends.reduce<Status>((best, status) => (rankOf(status) > rankOf(best) ? status : best), "built");
    return {
      id: link.id,
      from: link.from,
      to: link.to,
      ...(link.label !== undefined ? { label: link.label } : {}),
      kind: link.kind ?? "uses",
      ...(link.via !== undefined ? { via: link.via } : {}),
      status: link.status ?? highest,
      ...(link.milestone !== undefined ? { milestone: link.milestone } : {}),
      ...(link.note !== undefined ? { note: link.note } : {}),
      origin: link.origin,
    };
  });

  const resultFlows: Record<string, BlueprintFlow> = {};
  for (const record of rawFlows) {
    const participants: string[] = [];
    const seen = new Set<string>();
    const add = (id: string): void => {
      if (!seen.has(id)) {
        seen.add(id);
        participants.push(id);
      }
    };
    const walk = (steps: FlowStep[]): void => {
      for (const step of steps) {
        if ("text" in step) {
          add(step.from);
          add(step.to);
        } else if ("note" in step) {
          for (const over of Array.isArray(step.over) ? step.over : [step.over]) add(over);
        } else if ("frame" in step) {
          if ("steps" in step && Array.isArray(step.steps)) walk(step.steps);
          else if ("branches" in step && Array.isArray(step.branches)) {
            for (const branch of step.branches) if (Array.isArray(branch.steps)) walk(branch.steps);
          }
        }
      }
    };
    const steps = Array.isArray(record.input.steps) ? record.input.steps : [];
    walk(steps);
    const status = record.input.status ?? maxStatus(participants);
    const { title, summary, milestone } = record.input;
    resultFlows[record.id] = { title, summary, status, milestone, steps: record.input.steps, id: record.id, participants, origin: record.origin };
  }

  const resultMachines: Record<string, BlueprintMachine> = {};
  for (const record of rawMachines) {
    const input = record.input;
    const states: BlueprintState[] = (Array.isArray(input.states) ? input.states : []).map((state) => {
      if (typeof state === "string") return { id: state, label: state, final: false };
      return {
        id: state.id,
        label: state.label ?? state.id,
        final: state.final ?? false,
        ...(state.note !== undefined ? { note: state.note } : {}),
      };
    });
    resultMachines[record.id] = { ...input, id: record.id, states, origin: record.origin };
  }

  const zones: Blueprint["zones"] = {};
  for (const record of rawZones) zones[record.id] = { ...record.input, id: record.id, origin: record.origin };

  const layers: Blueprint["layers"] = {};
  const byOrder = [...rawLayers].sort((a, b) => a.input.order - b.input.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const record of byOrder) layers[record.id] = { ...record.input, id: record.id, origin: record.origin };

  const decisions: Blueprint["decisions"] = {};
  for (const record of rawDecisions) {
    const status: DecisionStatus = record.input.status ?? "accepted";
    const { title, date, context, choice, consequences, affects, supersedes } = record.input;
    decisions[record.id] = { title, date, status, context, choice, consequences, affects, supersedes, id: record.id, origin: record.origin };
  }

  const orderedMilestones = [...rawMilestones].sort((a, b) => {
    const ao = typeof a.input.order === "number" ? a.input.order : Number.POSITIVE_INFINITY;
    const bo = typeof b.input.order === "number" ? b.input.order : Number.POSITIVE_INFINITY;
    if (ao !== bo) return ao < bo ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const milestones: Blueprint["milestones"] = {};
  for (const record of orderedMilestones) {
    const status: MilestoneStatus = record.input.status ?? "next";
    const { title, order, summary, date } = record.input;
    milestones[record.id] = { title, order, status, summary, date, id: record.id, origin: record.origin };
  }

  const tours: Blueprint["tours"] = {};
  for (const record of rawTours) tours[record.id] = { ...record.input, id: record.id, origin: record.origin };

  const blueprint: Blueprint = {
    v: 1,
    title: config.title,
    ...(config.summary !== undefined ? { summary: config.summary } : {}),
    ...(config.site !== undefined ? { site: config.site } : {}),
    roots,
    nodes: resultNodes,
    links,
    flows: resultFlows,
    machines: resultMachines,
    zones,
    layers,
    ...(config.dependencyRule !== undefined ? { dependencyRule: config.dependencyRule } : {}),
    decisions,
    milestones,
    tours,
  };

  return { blueprint, findings };
};

const linkRecord = (id: string, input: LinkInput, origin: Origin): RawLink => ({
  id,
  from: input.from,
  to: input.to,
  ...(input.label !== undefined ? { label: input.label } : {}),
  ...(input.kind !== undefined ? { kind: input.kind } : {}),
  ...(input.via !== undefined ? { via: input.via } : {}),
  ...(input.status !== undefined ? { status: input.status } : {}),
  ...(input.milestone !== undefined ? { milestone: input.milestone } : {}),
  ...(input.note !== undefined ? { note: input.note } : {}),
  origin,
});

