/**
 * @file Placing a map level with ELK's layered algorithm: the focus as a frame around its members,
 * the neighbours beside it, orthogonal edges with their labels placed on them. A level whose
 * members mostly have no links between them is packed: its inside is laid out on its own, where
 * ELK packs unconnected cards into a block, and the links that leave it are drawn to the frame.
 * Answers absolute coordinates; deterministic for the same scene.
 */
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import { CARD, type MapScene, type SceneEdge } from "./scene.ts";

/** A box in board coordinates. */
export type Box = { x: number; y: number; w: number; h: number };

/** A point in board coordinates. */
export type Point = { x: number; y: number };

/** How a map level is placed: its edge routing and the direction its layers run. */
export type LayoutOptions = { routing?: "orthogonal" | "splines"; direction?: "right" | "down" };

/** A placed edge: corner points, or a spline's start, control and end points when `curved`. */
export type Route = { points: Point[]; curved: boolean; label?: Box };

/** A map level with every card, the frame and every edge placed. */
export type MapLayout = {
  scene: MapScene;
  w: number;
  h: number;
  frame?: Box;
  cards: Record<string, Box>;
  /** Routes by scene edge id; an edge drawn by another's route (a packed level's frame edges) has none. */
  edges: Record<string, Route>;
};

const MARGIN = 20;

const BASE_OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.randomSeed": "1",
  "elk.spacing.nodeNode": "22",
  "elk.layered.spacing.nodeNodeBetweenLayers": "56",
  "elk.spacing.edgeNode": "16",
  "elk.layered.spacing.edgeNodeBetweenLayers": "16",
  "elk.spacing.edgeEdge": "10",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "10",
  "elk.spacing.edgeLabel": "4",
  "elk.edgeLabels.inline": "true",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.layered.mergeEdges": "true",
  "elk.separateConnectedComponents": "true",
  "elk.spacing.componentComponent": "28",
  "elk.aspectRatio": "1.6",
  "elk.padding": `[top=${MARGIN},left=${MARGIN},bottom=${MARGIN},right=${MARGIN}]`,
};

const FRAME_PADDING = { top: CARD.frameTitle + 8, side: CARD.framePad };

const FRAME_OPTIONS: Record<string, string> = {
  "elk.padding": `[top=${FRAME_PADDING.top},left=${FRAME_PADDING.side},bottom=${FRAME_PADDING.side},right=${FRAME_PADDING.side}]`,
};

const elkEdge = (edge: SceneEdge, from: string, to: string): ElkExtendedEdge => ({
  id: edge.id,
  sources: [edge.reversed ? to : from],
  targets: [edge.reversed ? from : to],
  ...(edge.label ? { labels: [{ id: `${edge.id}:label`, text: edge.label, width: edge.labelW, height: edge.labelH }] } : {}),
});

const rootOptions = (options: LayoutOptions, hierarchical: boolean): Record<string, string> => ({
  ...BASE_OPTIONS,
  ...(hierarchical ? { "elk.hierarchyHandling": "INCLUDE_CHILDREN" } : {}),
  ...(options.routing === "splines"
    ? { "elk.edgeRouting": "SPLINES", "elk.layered.edgeRouting.splines.mode": "CONSERVATIVE" }
    : {}),
  ...(options.direction === "down" ? { "elk.direction": "DOWN" } : {}),
});

/** Every node's box and every edge's route in a placed ELK graph, in absolute coordinates. */
const absolute = (
  placed: ElkNode,
  curved: boolean,
  shift: Point = { x: 0, y: 0 },
): { boxes: Map<string, Box>; routes: Map<string, Route> } => {
  const offsets = new Map<string, Point>([[placed.id, shift]]);
  const boxes = new Map<string, Box>();
  const walk = (item: ElkNode, origin: Point): void => {
    for (const child of item.children ?? []) {
      const at = { x: origin.x + (child.x ?? 0), y: origin.y + (child.y ?? 0) };
      offsets.set(child.id, at);
      boxes.set(child.id, { x: at.x, y: at.y, w: child.width ?? 0, h: child.height ?? 0 });
      walk(child, at);
    }
  };
  walk(placed, shift);
  const routes = new Map<string, Route>();
  const collect = (item: ElkNode): void => {
    for (const edge of item.edges ?? []) {
      const extended = edge as ElkExtendedEdge & { container?: string };
      const origin = offsets.get(extended.container ?? item.id) ?? shift;
      const section = extended.sections?.[0];
      if (!section) continue;
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map((point) => ({
        x: origin.x + point.x,
        y: origin.y + point.y,
      }));
      const label = extended.labels?.[0];
      routes.set(edge.id, {
        points,
        curved,
        ...(label
          ? { label: { x: origin.x + (label.x ?? 0), y: origin.y + (label.y ?? 0), w: label.width ?? 0, h: label.height ?? 0 } }
          : {}),
      });
    }
    for (const child of item.children ?? []) collect(child);
  };
  collect(placed);
  return { boxes, routes };
};

/** Whether most of a level's members have no link to another member, so its inside is packed. */
const packs = (scene: MapScene): boolean => {
  if (!scene.focus) return false;
  const members = scene.cards.filter((card) => card.role === "member");
  if (members.length < 5) return false;
  const linked = new Set<string>();
  for (const edge of scene.edges) {
    if (!edge.context) {
      linked.add(edge.from);
      linked.add(edge.to);
    }
  }
  return members.filter((card) => !linked.has(card.id)).length * 2 > members.length;
};

/**
 * Place a map level.
 *
 * @param scene The level, its cards sized.
 * @param options The routing and the direction the layers run, right and orthogonal by default.
 * @returns Absolute boxes for the frame and the cards, and each edge's route and label box.
 */
export const layoutMap = async (scene: MapScene, options: LayoutOptions = {}): Promise<MapLayout> => {
  const curved = options.routing === "splines";
  const memberIds = new Set(scene.cards.filter((card) => card.role === "member").map((card) => card.id));
  const node = (id: string, w?: number, h?: number): ElkNode => {
    const card = scene.cards.find((item) => item.id === id);
    return { id, width: w ?? card?.w ?? 0, height: h ?? card?.h ?? 0 };
  };
  const members = [...memberIds].map((id) => node(id));
  const neighbors = scene.cards.filter((card) => card.role === "neighbor").map((card) => node(card.id));
  const elk = new ELK();

  if (!scene.focus || !packs(scene)) {
    const placed: ElkNode = await elk.layout({
      id: "root",
      layoutOptions: rootOptions(options, scene.focus !== undefined),
      children: scene.focus ? [{ id: scene.focus.id, layoutOptions: FRAME_OPTIONS, children: members }, ...neighbors] : members,
      edges: scene.edges.map((edge) => elkEdge(edge, edge.from, edge.to)),
    });
    const { boxes, routes } = absolute(placed, curved);
    const cards: Record<string, Box> = {};
    for (const card of scene.cards) cards[card.id] = boxes.get(card.id)!;
    return {
      scene,
      w: placed.width ?? 0,
      h: placed.height ?? 0,
      ...(scene.focus ? { frame: boxes.get(scene.focus.id)! } : {}),
      cards,
      edges: Object.fromEntries(routes),
    };
  }

  const focus = scene.focus.id;
  const inner: ElkNode = await elk.layout({
    id: "inside",
    layoutOptions: { ...rootOptions(options, false), "elk.padding": "[top=0,left=0,bottom=0,right=0]" },
    children: members,
    edges: scene.edges.filter((edge) => !edge.context).map((edge) => elkEdge(edge, edge.from, edge.to)),
  });
  const frameW = (inner.width ?? 0) + FRAME_PADDING.side * 2;
  const frameH = (inner.height ?? 0) + FRAME_PADDING.top + FRAME_PADDING.side;

  const toFrame = (id: string): string => (memberIds.has(id) ? focus : id);
  const outward = new Map<string, SceneEdge>();
  for (const edge of scene.edges.filter((item) => item.context)) {
    const from = toFrame(edge.from);
    const to = toFrame(edge.to);
    const key = `${from}\u0000${to}`;
    if (!outward.has(key)) outward.set(key, { ...edge, from, to, label: "" });
  }
  const outer: ElkNode = await elk.layout({
    id: "root",
    layoutOptions: rootOptions(options, false),
    children: [node(focus, frameW, frameH), ...neighbors],
    edges: [...outward.values()].map((edge) => elkEdge(edge, edge.from, edge.to)),
  });
  const placedOuter = absolute(outer, curved);
  const frame = placedOuter.boxes.get(focus)!;
  const placedInner = absolute(inner, curved, { x: frame.x + FRAME_PADDING.side, y: frame.y + FRAME_PADDING.top });

  const cards: Record<string, Box> = {};
  for (const card of scene.cards) cards[card.id] = (memberIds.has(card.id) ? placedInner : placedOuter).boxes.get(card.id)!;
  const edges: Record<string, Route> = Object.fromEntries(placedInner.routes);
  for (const edge of outward.values()) {
    const route = placedOuter.routes.get(edge.id);
    if (route) edges[edge.id] = route;
  }
  return { scene, w: outer.width ?? 0, h: outer.height ?? 0, frame, cards, edges };
};
