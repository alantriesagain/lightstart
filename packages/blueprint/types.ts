/**
 * @file The public types of a blueprint: what a project writes (the config, its parts and its
 * sources), the merged model a build answers and `blueprint.json` holds, and the findings of a
 * check.
 */

/** What a node is. The tree is made by `parent`; the kind decides its shape and the views it reaches. */
export type NodeKind = "person" | "external" | "system" | "container" | "component" | "store" | "entity" | "group";

/** Where a node, a link or a milestone stands, from what runs today to what is only planned. */
export type Status = "built" | "building" | "next" | "decided" | "later" | "retired";

/** What a link does between its two ends. */
export type LinkKind = "uses" | "calls" | "reads" | "writes" | "sends" | "depends";

/** Where a record was written: a part file or a source, as a path relative to the project. */
export type Origin = {
  file: string;
  source?: string;
};

/** One field of an entity. */
export type FieldInput = {
  name: string;
  type?: string;
  key?: "pk" | "fk";
  optional?: boolean;
  /** An entity's id this field points at; the ER view draws the edge from it. */
  ref?: string;
  /** How many of `ref` one row holds: `1`, `0..1`, `*`, `0..*`, `1..*` or `n..m`. */
  cardinality?: string;
  note?: string;
};

/** The descriptive fields a node carries, which a part may add to a node another file defines. */
export type NodeDetails = {
  name?: string;
  summary?: string;
  tech?: string;
  status?: Status;
  milestone?: string;
  /** Repository paths, relative to the project, that hold this node's code or text. */
  source?: string | string[];
  tags?: string[];
  zone?: string | string[];
  icon?: string;
  /** The architecture layer this node sits in; its children inherit it. */
  layer?: string;
  /** Which side of the hexagon an adapter is on: `driving` calls in, `driven` is called out to. */
  side?: Side;
};

/** Which side of the system an adapter is on, in hexagonal terms. */
export type Side = "driving" | "driven";

/** A node as a part writes it; its id is the record's key. */
export type NodeInput = NodeDetails & {
  kind: NodeKind;
  parent?: string;
  fields?: FieldInput[];
};

/** A link as a part writes it. Either end may be at any depth of the tree. */
export type LinkInput = {
  id?: string;
  from: string;
  to: string;
  label?: string;
  kind?: LinkKind;
  /** The protocol or channel: `rpc`, `HTTP`, `CDP`, `D-Bus`. */
  via?: string;
  status?: Status;
  milestone?: string;
  note?: string;
};

/** A message from one node to another in a flow. */
export type FlowMessage = {
  from: string;
  to: string;
  text: string;
  reply?: boolean;
  async?: boolean;
  via?: string;
};

/** A note over one node or a span of them in a flow. */
export type FlowNote = {
  note: string;
  over: string | string[];
};

/** One branch of an `alt` or `par` frame. */
export type FlowBranch = {
  label?: string;
  steps: FlowStep[];
};

/** A frame around steps: `opt` and `loop` hold one list, `alt` and `par` hold branches. */
export type FlowFrame =
  | { frame: "opt" | "loop"; label?: string; steps: FlowStep[] }
  | { frame: "alt" | "par"; branches: FlowBranch[] };

/** One step of a flow, told apart by its keys: `text` a message, `note` a note, `frame` a frame. */
export type FlowStep = FlowMessage | FlowNote | FlowFrame;

/** A named interaction between nodes, drawn as a sequence; its participants come from its steps. */
export type FlowInput = {
  title: string;
  summary?: string;
  status?: Status;
  milestone?: string;
  steps: FlowStep[];
};

/** A state of a machine: its id, or an object with a label, a final flag and a note. */
export type StateInput = string | { id: string; label?: string; final?: boolean; note?: string };

/** A transition between two states. */
export type TransitionInput = {
  from: string;
  to: string;
  on?: string;
  guard?: string;
  action?: string;
};

/** A state machine, usually the lifecycle of one node. */
export type MachineInput = {
  title: string;
  /** The node whose lifecycle this is. */
  of?: string;
  summary?: string;
  states: StateInput[];
  initial: string;
  transitions: TransitionInput[];
};

/** A region that cuts across the tree, such as a trust zone; nodes join it by `zone`. */
/**
 * A layer of the architecture, as onion, clean and hexagonal styles draw it: rings from the core
 * (\`order\` 0) outward, dependencies allowed to point inward only.
 */
export type LayerInput = {
  title: string;
  order: number;
  summary?: string;
  /**
   * A concern across the other layers (observability, security, configuration): drawn as a dashed
   * ring at its \`order\`, and a link into it never counts as pointing outward.
   */
  crossCutting?: boolean;
};

export type ZoneInput = {
  title: string;
  summary?: string;
};

/** Where a decision stands. */
export type DecisionStatus = "proposed" | "accepted" | "superseded";

/** A decision and why, linked to the nodes it shapes. */
export type DecisionInput = {
  title: string;
  date?: string;
  status?: DecisionStatus;
  context?: string;
  choice: string;
  consequences?: string;
  affects?: string[];
  supersedes?: string;
};

/** Where a milestone stands. */
export type MilestoneStatus = "done" | "active" | "next" | "later";

/** A step of the roadmap; nodes, links and flows name it by `milestone`. */
export type MilestoneInput = {
  title: string;
  order?: number;
  status?: MilestoneStatus;
  summary?: string;
  date?: string;
};

/** One stop of a tour: what it says and what the explorer shows while it does. */
export type TourStep = {
  title: string;
  text: string;
  focus?: string;
  highlight?: string[];
  flow?: string;
  machine?: string;
};

/** A guided walk through the model, from the whole picture to the details. */
export type TourInput = {
  title: string;
  summary?: string;
  steps: TourStep[];
};

/** What one part file, or one source, adds to the model. */
export type PartInput = {
  /** The parent of every node in this part that names none. */
  parent?: string;
  nodes?: Record<string, NodeInput>;
  /** Details added to nodes defined elsewhere, usually by a source; the id must exist. */
  annotate?: Record<string, NodeDetails>;
  links?: LinkInput[];
  flows?: Record<string, FlowInput>;
  machines?: Record<string, MachineInput>;
  zones?: Record<string, ZoneInput>;
  layers?: Record<string, LayerInput>;
  decisions?: Record<string, DecisionInput>;
  milestones?: Record<string, MilestoneInput>;
  tours?: Record<string, TourInput>;
};

/** What a source reads the project through; every path is relative to the project root. */
export type SourceContext = {
  root: string;
  glob(pattern: string): string[];
  exists(path: string): boolean;
  read(path: string): string;
  readJson(path: string): unknown;
};

/** An importer: reads the project and answers a part, its nodes marked with the source's name. */
export type Source = {
  name: string;
  run(ctx: SourceContext): PartInput | Promise<PartInput>;
};

/** `blueprints/blueprint.ts`: the model's title, where its parts are and what reads the code. */
export type BlueprintConfig = {
  title: string;
  summary?: string;
  /** Globs relative to `blueprints/`; `model/**\/*.ts` and `model/**\/*.js` when absent. */
  parts?: string | string[];
  /** Sources, or paths relative to `blueprints/` of modules default-exporting one. */
  sources?: Array<Source | string>;
  /** Where the built site is published, for links from a README. */
  site?: { url?: string; base?: string };
  /**
   * What a link from an inner layer to an outer one does: drawn in the layers view (\`show\`, the
   * default), or also reported by \`blueprint:check\` as \`layer-direction\` (\`check\`).
   */
  dependencyRule?: "show" | "check";
};

/** A field as the model holds it. */
export type Field = FieldInput;

/** A node with its id, its place in the tree and every default filled. */
export type BlueprintNode = {
  id: string;
  kind: NodeKind;
  name: string;
  summary?: string;
  tech?: string;
  status: Status;
  milestone?: string;
  source: string[];
  tags: string[];
  zones: string[];
  icon?: string;
  /** The layer, its own or the nearest ancestor's. */
  layer?: string;
  side?: Side;
  parent?: string;
  /** Child ids, in the order they were defined. */
  children: string[];
  /** 0 for a root. */
  depth: number;
  fields: Field[];
  /** `blueprints/notes/<id>.md`, when present. */
  notes?: string;
  origin: Origin;
  /** The files that annotated this node, in load order. */
  annotatedBy: Origin[];
};

/** A link with its id, kind and status filled. */
export type BlueprintLink = {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind: LinkKind;
  via?: string;
  status: Status;
  milestone?: string;
  note?: string;
  origin: Origin;
};

/** A flow with its id and its participants in the order they first appear. */
export type BlueprintFlow = FlowInput & {
  id: string;
  status: Status;
  participants: string[];
  origin: Origin;
};

/** A state of a machine, normalised. */
export type BlueprintState = { id: string; label: string; final: boolean; note?: string };

/** A machine with its id and its states normalised. */
export type BlueprintMachine = Omit<MachineInput, "states"> & {
  id: string;
  states: BlueprintState[];
  origin: Origin;
};

/** A record with its id and where it was written. */
export type Identified<T> = T & { id: string; origin: Origin };

/** The merged model: what `light blueprint:build` writes as `blueprint.json` and the explorer reads. */
export type Blueprint = {
  v: 1;
  title: string;
  summary?: string;
  site?: { url?: string; base?: string };
  /** Root node ids, in the order they were defined. */
  roots: string[];
  /** Every node, by id, parents before children in definition order. */
  nodes: Record<string, BlueprintNode>;
  links: BlueprintLink[];
  flows: Record<string, BlueprintFlow>;
  machines: Record<string, BlueprintMachine>;
  zones: Record<string, Identified<ZoneInput>>;
  /** Ordered from the core outward. */
  layers: Record<string, Identified<LayerInput>>;
  dependencyRule?: "show" | "check";
  decisions: Record<string, Identified<DecisionInput> & { status: DecisionStatus }>;
  /** Sorted by `order`, then by id. */
  milestones: Record<string, Identified<MilestoneInput> & { status: MilestoneStatus }>;
  tours: Record<string, Identified<TourInput>>;
};

/** One thing a load or a check found. */
export type Finding = {
  rule: string;
  severity: "error" | "warning";
  message: string;
  /** The file it was written in, relative to the project. */
  at?: string;
  /** The record it is about. */
  id?: string;
};

/** What loading a project's blueprint answers: the model when it could be merged, and the findings. */
export type LoadResult = {
  blueprint?: Blueprint;
  findings: Finding[];
};
