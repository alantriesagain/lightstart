/**
 * @file The layers view, as onion and clean architecture draw a system: rings from the core outward,
 * each ring split into the nodes that sit in it, adapters on the hexagon's sides (driving on the
 * left, driven on the right), an arrow saying dependencies point inward, and every link that
 * points outward drawn across the rings. Pure.
 */
import { measure, wrap } from "./text.ts";
import { boardDocument, escape, n, statusClass, type SvgOptions } from "./svg.ts";
import type { Blueprint, BlueprintLink, BlueprintNode, Identified, LayerInput } from "./types.ts";

/** The id of the layers view. */
export const LAYERS_VIEW = "layers";

/** A layer's position from the core (0) outward, or -1 for a node in no layer. */
export const layerIndex = (blueprint: Blueprint, node: BlueprintNode | undefined): number =>
  node?.layer === undefined ? -1 : Object.keys(blueprint.layers).indexOf(node.layer);

/**
 * The nodes each layer shows: every node in the layer whose parent is not, so a group placed in a
 * layer stands for everything inside it.
 */
export const layerMembers = (blueprint: Blueprint): Record<string, BlueprintNode[]> => {
  const members: Record<string, BlueprintNode[]> = {};
  for (const id of Object.keys(blueprint.layers)) members[id] = [];
  for (const node of Object.values(blueprint.nodes)) {
    if (node.layer === undefined || !members[node.layer]) continue;
    const parent = node.parent === undefined ? undefined : blueprint.nodes[node.parent];
    if (parent?.layer !== node.layer) members[node.layer]!.push(node);
  }
  return members;
};

/** The member that stands for a node in the layers view: itself or its nearest ancestor shown. */
export const layerMemberOf = (blueprint: Blueprint, id: string, shown: ReadonlySet<string>): string | undefined => {
  for (let at: BlueprintNode | undefined = blueprint.nodes[id]; at; at = at.parent === undefined ? undefined : blueprint.nodes[at.parent]) {
    if (shown.has(at.id)) return at.id;
  }
  return undefined;
};

/** Whether a link runs from a layer nearer the core to one further out that is not cross-cutting. */
export const pointsOutward = (blueprint: Blueprint, link: BlueprintLink): boolean => {
  const target = blueprint.nodes[link.to];
  if (target?.layer !== undefined && blueprint.layers[target.layer]?.crossCutting) return false;
  const from = layerIndex(blueprint, blueprint.nodes[link.from]);
  const to = layerIndex(blueprint, target);
  return from >= 0 && to >= 0 && from < to;
};

/** Links whose source sits in a layer nearer the core than their target: a dependency pointing outward. */
export const outwardLinks = (blueprint: Blueprint): BlueprintLink[] => blueprint.links.filter((link) => pointsOutward(blueprint, link));

/** A node's place on a ring: its angles, its name in lines, and the point its links are drawn from. */
export type RingSector = { id: string; node: BlueprintNode; a0: number; a1: number; lines: string[]; x: number; y: number; outward: number };

/** A ring, or the core when `inner` is 0. */
export type Ring = { layer: Identified<LayerInput>; index: number; inner: number; outer: number; sectors: RingSector[] };

/** Outward links between two shown nodes, drawn as one arc. */
export type RingCrossing = { from: string; to: string; links: BlueprintLink[] };

/** The layers view placed. */
export type LayersLayout = { id: string; title: string; w: number; h: number; cx: number; cy: number; rings: Ring[]; crossings: RingCrossing[] };

const LABEL = { size: 12.5, line: 15, wrap: 112, pad: 26 };
/** Names set along a ring: their size, the distance between lines, and the room around each. */
const ARC = { size: 12, line: 13, badge: 11, pad: 18, edge: 9 };
const TITLE = { size: 10.5 };
const GAP_ARROW = 36;
const MARGIN = 56;

const polar = (cx: number, cy: number, r: number, a: number): { x: number; y: number } => ({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });

/**
 * Place the layers view: radii grow until each ring's labels fit along it and across it.
 *
 * @param blueprint The merged model.
 * @returns The layout, or null when the model has no layer with a node in it.
 */
export const layoutLayers = (blueprint: Blueprint): LayersLayout | null => {
  const layers = Object.values(blueprint.layers);
  const members = layerMembers(blueprint);
  if (!layers.some((layer) => members[layer.id]!.length > 0)) return null;
  const labelOf = (node: BlueprintNode): { lines: string[]; w: number; h: number } => {
    const lines = wrap(node.name, LABEL.wrap, { size: LABEL.size, weight: "bold" }, 2);
    return { lines, w: Math.max(...lines.map((line) => measure(line, { size: LABEL.size, weight: "bold" }))), h: lines.length * LABEL.line };
  };

  const shown = new Set(Object.values(members).flat().map((node) => node.id));
  const crossings = new Map<string, RingCrossing>();
  for (const link of outwardLinks(blueprint)) {
    const from = layerMemberOf(blueprint, link.from, shown);
    const to = layerMemberOf(blueprint, link.to, shown);
    if (!from || !to || from === to) continue;
    const key = `${from}->${to}`;
    const crossing = crossings.get(key) ?? { from, to, links: [] };
    crossing.links.push(link);
    crossings.set(key, crossing);
  }
  const outward = new Map<string, number>();
  for (const crossing of crossings.values()) outward.set(crossing.from, (outward.get(crossing.from) ?? 0) + crossing.links.length);

  const rings: Ring[] = [];
  let radius = 0;
  layers.forEach((layer, index) => {
    const nodes = [...members[layer.id]!].sort((a, b) => (a.side === b.side ? 0 : a.side === "driven" ? -1 : b.side === "driven" ? 1 : a.side === "driving" ? 1 : -1));
    const labels = nodes.map(labelOf);
    const titleW = measure(layer.title.toUpperCase(), { size: TITLE.size, weight: "bold" }) + 24;
    if (index === 0) {
      const widest = Math.max(titleW, ...labels.map((label) => label.w + 12));
      const tall = 22 + labels.reduce((sum, label) => sum + label.h + 6, 0);
      const r = Math.max(54, widest / 2 + 14, tall / 2 + 16);
      const sectors: RingSector[] = [];
      let y = -tall / 2 + 26;
      nodes.forEach((node, at) => {
        sectors.push({ id: node.id, node, a0: 0, a1: 0, lines: labels[at]!.lines, x: 0, y, outward: outward.get(node.id) ?? 0 });
        y += labels[at]!.h + 6;
      });
      rings.push({ layer, index, inner: 0, outer: r, sectors });
      radius = r;
      return;
    }
    const style = { size: ARC.size, weight: "bold" as const };
    const one = nodes.map((node) => ({ lines: [node.name], w: measure(node.name, style) }));
    const two = nodes.map((node) => {
      if (!/\s/.test(node.name.trim())) return { lines: [node.name], w: measure(node.name, style) };
      const lines = wrap(node.name, Math.max(60, measure(node.name, style) / 2 + 24), style, 2);
      return { lines, w: Math.max(...lines.map((line) => measure(line, style))) };
    });
    const set = one.map((label, position) => (label.w > 96 ? { ...two[position]! } : { ...label }));
    const badged = nodes.some((node) => (outward.get(node.id) ?? 0) > 0);
    const thickness = (): number => Math.max(...set.map((label) => label.lines.length)) * ARC.line + (badged ? ARC.badge : 0) + ARC.edge * 2;
    const needed = (): number => set.reduce((sum, label) => sum + label.w + ARC.pad, 0) + titleW + GAP_ARROW;
    let thick = thickness();
    while (needed() > 2 * Math.PI * (radius + thick / 2)) {
      let widest = -1;
      set.forEach((label, position) => {
        if (label.lines.length === 1 && two[position]!.lines.length === 2 && (widest === -1 || label.w > set[widest]!.w)) widest = position;
      });
      if (widest === -1) break;
      set[widest] = { ...two[widest]! };
      thick = thickness();
    }
    const inner = Math.max(radius, needed() / (2 * Math.PI) - thick / 2);
    if (inner > radius && rings.length) rings[rings.length - 1]!.outer = inner;
    const mid = inner + thick / 2;
    const titleArc = titleW / mid;
    const arrowArc = GAP_ARROW / mid;
    const free = 2 * Math.PI - titleArc - arrowArc;
    const need = set.map((label) => label.w + ARC.pad);
    const total = need.reduce((sum, width) => sum + width, 0) || 1;
    const arcs = [
      { from: -Math.PI / 2 + titleArc / 2, to: Math.PI - arrowArc / 2 },
      { from: Math.PI + arrowArc / 2, to: (3 * Math.PI) / 2 - titleArc / 2 },
    ];
    const split = (arcs[0]!.to - arcs[0]!.from) / free;
    const side: number[] = [];
    let at = 0;
    for (const width of need) {
      side.push((at + width / 2) / total < split ? 0 : 1);
      at += width;
    }
    const sectors: RingSector[] = [];
    for (const which of [0, 1]) {
      const arc = arcs[which]!;
      const ids = nodes.map((_, position) => position).filter((position) => side[position] === which);
      const sum = ids.reduce((acc, position) => acc + need[position]!, 0);
      let a = arc.from;
      for (const position of ids) {
        const span = ((arc.to - arc.from) * need[position]!) / sum;
        const p = polar(0, 0, mid, a + span / 2);
        sectors.push({ id: nodes[position]!.id, node: nodes[position]!, a0: a, a1: a + span, lines: set[position]!.lines, x: p.x, y: p.y, outward: outward.get(nodes[position]!.id) ?? 0 });
        a += span;
      }
    }
    rings.push({ layer, index, inner, outer: inner + thick, sectors });
    radius = inner + thick;
  });

  const size = 2 * (radius + MARGIN);
  const cx = size / 2;
  const cy = size / 2;
  for (const ring of rings) {
    for (const sector of ring.sectors) {
      sector.x += cx;
      sector.y += cy;
    }
  }
  return { id: LAYERS_VIEW, title: `${blueprint.title}: layers`, w: size, h: size + 40, cx, cy, rings, crossings: [...crossings.values()] };
};

/**
 * A sector's name set along its ring: each line on its own arc, read left to right (the lower half
 * runs the other way so it is not upside down), the outward count as a last, smaller line.
 */
const arcLabel = (cx: number, cy: number, ring: Ring, sector: RingSector): string => {
  const mid = (ring.inner + ring.outer) / 2;
  const angle = (sector.a0 + sector.a1) / 2;
  const lower = Math.sin(angle) > 0.05;
  const rows: Array<{ text: string; badge: boolean }> = sector.lines.map((text) => ({ text, badge: false }));
  if (sector.outward) rows.push({ text: `↗ ${sector.outward} out`, badge: true });
  const heights = rows.map((row) => (row.badge ? ARC.badge : ARC.line));
  const total = heights.reduce((sum, height) => sum + height, 0);
  let offset = total / 2;
  return rows
    .map((row, index) => {
      const centre = offset - heights[index]! / 2;
      offset -= heights[index]!;
      const r = lower ? mid - centre : mid + centre;
      const baseline = lower ? r + (row.badge ? 3.5 : 4) : r - (row.badge ? 3.5 : 4);
      const [from, to] = lower ? [sector.a1, sector.a0] : [sector.a0, sector.a1];
      const start = polar(cx, cy, baseline, from);
      const end = polar(cx, cy, baseline, to);
      const id = `bp-arc-${sector.id}-${index}`.replace(/[^A-Za-z0-9_-]/g, "-");
      const large = sector.a1 - sector.a0 > Math.PI ? 1 : 0;
      return (
        `<path id="${id}" class="label-arc" d="M${n(start.x)} ${n(start.y)} A${n(baseline)} ${n(baseline)} 0 ${large} ${lower ? 0 : 1} ${n(end.x)} ${n(end.y)}"/>` +
        `<text class="${row.badge ? "outward-count" : "ring-name"}"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${escape(row.text)}</textPath></text>`
      );
    })
    .join("");
};

const sectorPath = (cx: number, cy: number, inner: number, outer: number, a0: number, a1: number): string => {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const p0 = polar(cx, cy, inner, a0);
  const p1 = polar(cx, cy, inner, a1);
  const p2 = polar(cx, cy, outer, a1);
  const p3 = polar(cx, cy, outer, a0);
  return `M${n(p0.x)} ${n(p0.y)} A${n(inner)} ${n(inner)} 0 ${large} 1 ${n(p1.x)} ${n(p1.y)} L${n(p2.x)} ${n(p2.y)} A${n(outer)} ${n(outer)} 0 ${large} 0 ${n(p3.x)} ${n(p3.y)} Z`;
};

/**
 * Draw the placed layers view as a standalone SVG document.
 *
 * @param layout The placed view.
 * @param options The theme, the icon lookup and whether to leave the header out.
 * @returns The SVG markup.
 */
export const renderLayersSvg = (layout: LayersLayout, options: SvgOptions): string => {
  const { cx, cy } = layout;
  const parts: string[] = [];
  const outCount = new Map<string, number>();
  for (const crossing of layout.crossings) outCount.set(crossing.from, (outCount.get(crossing.from) ?? 0) + crossing.links.length);
  const badge = (sector: RingSector): string => {
    const count = outCount.get(sector.id);
    if (!count) return "";
    const y = sector.y + ((sector.lines.length - 1) * 15) / 2 + 20;
    return `<text class="outward-count" x="${n(sector.x)}" y="${n(y)}" text-anchor="middle">↗ ${count} out</text>`;
  };
  for (const ring of [...layout.rings].reverse()) {
    parts.push(`<circle class="ring ring-${ring.index % 6}${ring.layer.crossCutting ? " across" : ""}" cx="${n(cx)}" cy="${n(cy)}" r="${n(ring.outer)}"/>`);
  }
  for (const ring of layout.rings) {
    const titleR = ring.inner === 0 ? 0 : (ring.inner + ring.outer) / 2;
    const titleY = ring.inner === 0 ? cy - ring.outer + 22 : cy - titleR + 4;
    parts.push(`<text class="ring-title" x="${n(cx)}" y="${n(titleY)}" text-anchor="middle">${escape(ring.layer.title.toUpperCase())}</text>`);
    for (const sector of ring.sectors) {
      if (ring.inner === 0) {
        const lines = sector.lines
          .map((line, index) => `<text class="ring-name" x="${n(sector.x)}" y="${n(sector.y - ((sector.lines.length - 1) * 15) / 2 + 4.5 + index * 15)}" text-anchor="middle">${escape(line)}</text>`)
          .join("");
        parts.push(`<g class="node ring-member ${statusClass(sector.node.status)}" data-id="${escape(sector.id)}">${lines}${badge(sector)}</g>`);
        continue;
      }
      const edges = [sector.a0, sector.a1].map((angle) => {
        const a = polar(cx, cy, ring.inner, angle);
        const b = polar(cx, cy, ring.outer, angle);
        return `<line class="ring-divider" x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}"/>`;
      });
      parts.push(
        `<g class="node ring-member ${statusClass(sector.node.status)}" data-id="${escape(sector.id)}">` +
          `<path class="sector" d="${sectorPath(cx, cy, ring.inner, ring.outer, sector.a0, sector.a1)}"/>` +
          edges.join("") +
          arcLabel(cx, cy, ring, sector) +
          `</g>`,
      );
    }
  }
  const byId = new Map(layout.rings.flatMap((ring) => ring.sectors.map((sector) => [sector.id, sector] as const)));
  for (const crossing of layout.crossings) {
    const from = byId.get(crossing.from)!;
    const to = byId.get(crossing.to)!;
    const control = { x: cx + ((from.x + to.x) / 2 - cx) * 0.35, y: cy + ((from.y + to.y) / 2 - cy) * 0.35 };
    const length = Math.hypot(to.x - control.x, to.y - control.y) || 1;
    const end = { x: to.x - ((to.x - control.x) / length) * 16, y: to.y - ((to.y - control.y) / length) * 16 };
    const ux = (end.x - control.x) / (Math.hypot(end.x - control.x, end.y - control.y) || 1);
    const uy = (end.y - control.y) / (Math.hypot(end.x - control.x, end.y - control.y) || 1);
    const head = `M${n(end.x)} ${n(end.y)} L${n(end.x - ux * 9 - uy * 4.5)} ${n(end.y - uy * 9 + ux * 4.5)} L${n(end.x - ux * 9 + uy * 4.5)} ${n(end.y - uy * 9 - ux * 4.5)} Z`;
    parts.push(
      `<g class="link outward" data-id="${escape(`${crossing.from}->${crossing.to}`)}"><title>${escape(crossing.links.map((link) => link.label ?? link.kind).join(", "))}</title>` +
        `<path class="outward-line" d="M${n(from.x)} ${n(from.y)} Q${n(control.x)} ${n(control.y)} ${n(end.x)} ${n(end.y)}"/><path class="outward-head" d="${head}"/></g>`,
    );
  }
  const outer = layout.rings[layout.rings.length - 1]!.outer;
  const core = layout.rings[0]!.outer;
  const y = cy;
  parts.push(
    `<g class="inward"><path class="inward-arrow" d="M${n(cx - outer - 30)} ${n(y - 7)} L${n(cx - core - 22)} ${n(y - 7)} L${n(cx - core - 22)} ${n(y - 15)} L${n(cx - core - 4)} ${n(y)} L${n(cx - core - 22)} ${n(y + 15)} L${n(cx - core - 22)} ${n(y + 7)} L${n(cx - outer - 30)} ${n(y + 7)} Z"/>` +
      `<text class="inward-text" x="${n(cx - outer - 26)}" y="${n(y - 14)}">Dependencies point inward</text></g>`,
  );
  const outward = layout.crossings.reduce((sum, crossing) => sum + crossing.links.length, 0);
  parts.push(
    `<text class="meta" x="20" y="${n(layout.h - 16)}">${
      outward ? `<tspan class="outward-key">↗</tspan> ${outward} link${outward === 1 ? "" : "s"} point outward, from an inner layer to an outer one` : "Every link points inward or stays in its layer"
    }</text>`,
  );
  return boardDocument({ id: layout.id, width: layout.w, height: layout.h, theme: options.theme, crumb: "Layers", title: layout.title, ...(options.bare ? { bare: true } : {}), body: parts.join("") });
};
