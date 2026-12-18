/**
 * @file What one map level shows: the focus as a frame, its children as cards, the nodes outside it
 * that its descendants talk to as compact neighbours, and every link rolled up to the cards and
 * neighbours it falls between, with counts. Sizes come from the text the cards hold. Pure.
 */
import { measure, wrap } from "./text.ts";
import type { Blueprint, BlueprintLink, BlueprintNode, LinkKind, Status } from "./types.ts";

/** A card's part in a map level. */
export type SceneRole = "member" | "neighbor";

/** A card on a map level, sized and with its text already set in lines. */
export type SceneCard = {
  id: string;
  role: SceneRole;
  node: BlueprintNode;
  w: number;
  h: number;
  nameLines: string[];
  summaryLines: string[];
  /** Descendants below the card, shown as "n inside" and meaning it can be opened. */
  inside: number;
};

/** Links between two cards (or a card and the frame) rolled into one edge. */
export type SceneEdge = {
  id: string;
  from: string;
  to: string;
  links: BlueprintLink[];
  /** Links run both ways, so the edge has a head at each end. */
  both: boolean;
  /** The edge reaches a neighbour or the frame: drawn fainter and without a label. */
  context: boolean;
  /**
   * Laid out from \`to\` to \`from\`, so a neighbour sits on one side of the frame: upstream when
   * most of its links run inward, downstream otherwise. The arrowhead still marks \`to\`.
   */
  reversed: boolean;
  label: string;
  /** The label's set width and height, 0 when there is no label. */
  labelW: number;
  labelH: number;
  kind: LinkKind;
  /** The most built status among the links: an edge is drawn as planned only when all of them are. */
  status: Status;
  via: string[];
};

/** One map level, ready for layout. */
export type MapScene = {
  id: string;
  title: string;
  /** The nodes from the root down to the focus, for the breadcrumb; empty at the top. */
  path: Array<{ id: string; name: string }>;
  focus?: BlueprintNode;
  cards: SceneCard[];
  edges: SceneEdge[];
};

/** The sizes and type the cards are set in; the renderer draws with the same numbers. */
export const CARD = {
  width: 212,
  neighborWidth: 176,
  pad: 12,
  icon: 22,
  kindSize: 9.5,
  nameSize: 13.5,
  nameLine: 17,
  techSize: 10,
  techLine: 14,
  summarySize: 11.5,
  summaryLine: 15,
  summaryLines: 2,
  footer: 24,
  labelSize: 10.5,
  labelPadX: 7,
  labelH: 18,
  frameTitle: 44,
  framePad: 18,
} as const;

const RANK: Record<Status, number> = { built: 0, building: 1, decided: 2, next: 3, later: 4, retired: 5 };

/** The id of the map level that opens `focus`, or the top level for none. */
export const mapViewId = (focus?: string): string => (focus === undefined ? "map" : `map.${focus}`);

/** Every map level a blueprint has: the top, then one for each node with children, in tree order. */
export const mapViews = (blueprint: Blueprint): string[] => [
  mapViewId(),
  ...Object.values(blueprint.nodes)
    .filter((node) => node.children.length > 0)
    .map((node) => mapViewId(node.id)),
];

const descendants = (blueprint: Blueprint, id: string): number => {
  const node = blueprint.nodes[id];
  if (!node) return 0;
  return node.children.reduce((sum, child) => sum + 1 + descendants(blueprint, child), 0);
};

const ancestors = (blueprint: Blueprint, id: string): string[] => {
  const chain: string[] = [];
  for (let at = blueprint.nodes[id]?.parent; at !== undefined; at = blueprint.nodes[at]?.parent) chain.unshift(at);
  return chain;
};

/**
 * The card a node is drawn as on the level that opens `focus`: the member holding it, the focus
 * itself, or the widest node outside the focus that holds it without holding the focus.
 */
const representative = (blueprint: Blueprint, id: string, focus: string | undefined, members: Set<string>): string => {
  const chain = [...ancestors(blueprint, id), id];
  for (const at of chain) if (members.has(at)) return at;
  if (focus !== undefined && chain.includes(focus)) return focus;
  const around = new Set(focus === undefined ? [] : [...ancestors(blueprint, focus), focus]);
  for (const at of chain) if (!around.has(at)) return at;
  return id;
};

const sizeCard = (blueprint: Blueprint, node: BlueprintNode, role: SceneRole): SceneCard => {
  const inside = descendants(blueprint, node.id);
  if (role === "neighbor") {
    const textW = CARD.neighborWidth - CARD.pad * 2 - CARD.icon - 8;
    const nameLines = wrap(node.name, textW, { size: 12.5, weight: "bold" }, 2);
    return {
      id: node.id,
      role,
      node,
      w: CARD.neighborWidth,
      h: Math.max(CARD.icon, nameLines.length * 15 + 13) + CARD.pad * 2 - 4,
      nameLines,
      summaryLines: [],
      inside,
    };
  }
  const textW = CARD.width - CARD.pad * 2;
  const nameLines = wrap(node.name, textW, { size: CARD.nameSize, weight: "bold" }, 2);
  const summaryLines = node.summary ? wrap(node.summary, textW, { size: CARD.summarySize }, CARD.summaryLines) : [];
  const h =
    CARD.pad +
    CARD.icon +
    6 +
    nameLines.length * CARD.nameLine +
    (node.tech ? CARD.techLine : 0) +
    (summaryLines.length ? 4 + summaryLines.length * CARD.summaryLine : 0) +
    CARD.pad +
    (inside > 0 ? CARD.footer : 0);
  return { id: node.id, role, node, w: CARD.width, h, nameLines, summaryLines, inside };
};

const edgeLabel = (links: BlueprintLink[]): string => {
  const labels = [...new Set(links.map((link) => link.label).filter((label): label is string => !!label))];
  if (links.length === 1) return labels[0] ?? "";
  if (labels.length === 0) return `${links.length} links`;
  if (labels.length === 1) return `${labels[0]} ×${links.length}`;
  return `${labels[0]} +${links.length - 1}`;
};

/**
 * The level of the map that opens `focus`, or the top level when it is absent.
 *
 * @param blueprint The merged model.
 * @param focus The node whose children the level shows.
 * @returns The scene, or null when `focus` names no node or a node with no children.
 */
export const mapScene = (blueprint: Blueprint, focus?: string): MapScene | null => {
  const focusNode = focus === undefined ? undefined : blueprint.nodes[focus];
  if (focus !== undefined && (!focusNode || focusNode.children.length === 0)) return null;
  const memberIds = focusNode ? focusNode.children : blueprint.roots;
  const members = new Set(memberIds);

  const grouped = new Map<string, BlueprintLink[]>();
  const neighbors: string[] = [];
  for (const link of blueprint.links) {
    if (!blueprint.nodes[link.from] || !blueprint.nodes[link.to]) continue;
    const from = representative(blueprint, link.from, focus, members);
    const to = representative(blueprint, link.to, focus, members);
    if (from === to) continue;
    const inside = (id: string): boolean => members.has(id) || id === focus;
    if (!inside(from) && !inside(to)) continue;
    for (const end of [from, to]) if (!inside(end) && !neighbors.includes(end)) neighbors.push(end);
    const forward = `${from}\u0000${to}`;
    const key = grouped.has(forward) || !grouped.has(`${to}\u0000${from}`) ? forward : `${to}\u0000${from}`;
    grouped.set(key, [...(grouped.get(key) ?? []), link]);
  }

  const cards = [
    ...memberIds.map((id) => sizeCard(blueprint, blueprint.nodes[id]!, "member")),
    ...neighbors.map((id) => sizeCard(blueprint, blueprint.nodes[id]!, "neighbor")),
  ];

  const edges: SceneEdge[] = [...grouped.entries()].map(([key, links]) => {
    const [from, to] = key.split("\u0000") as [string, string];
    const context = !members.has(from) || !members.has(to);
    const both = links.some((link) => representative(blueprint, link.from, focus, members) === to);
    const label = context ? "" : edgeLabel(links);
    const status = links.reduce<Status>((best, link) => (RANK[link.status] < RANK[best] ? link.status : best), "retired");
    return {
      id: `${from}->${to}`,
      from,
      to,
      links,
      both,
      context,
      reversed: false,
      label,
      labelW: label ? Math.ceil(measure(label, { size: CARD.labelSize })) + CARD.labelPadX * 2 : 0,
      labelH: label ? CARD.labelH : 0,
      kind: links[0]!.kind,
      status,
      via: [...new Set(links.map((link) => link.via).filter((via): via is string => !!via))],
    };
  });

  const inward = new Map<string, number>();
  for (const edge of edges) {
    if (!members.has(edge.from) && edge.from !== focus) inward.set(edge.from, (inward.get(edge.from) ?? 0) + edge.links.length);
    if (!members.has(edge.to) && edge.to !== focus) inward.set(edge.to, (inward.get(edge.to) ?? 0) - edge.links.length);
  }
  const upstream = (id: string): boolean => (inward.get(id) ?? 0) > 0;
  for (const edge of edges) {
    const fromOutside = inward.has(edge.from);
    const toOutside = inward.has(edge.to);
    edge.reversed = (fromOutside && !upstream(edge.from)) || (toOutside && upstream(edge.to));
  }

  return {
    id: mapViewId(focus),
    title: focusNode ? focusNode.name : blueprint.title,
    path: focus === undefined ? [] : [...ancestors(blueprint, focus), focus].map((id) => ({ id, name: blueprint.nodes[id]!.name })),
    ...(focusNode ? { focus: focusNode } : {}),
    cards,
    edges,
  };
};
