/**
 * @file The data view: the entities under one parent drawn as tables (key, name and type per
 * field), the relations their `ref` fields make as edges with crow's-foot ends, and the entities
 * outside the parent they point at as compact tables, placed by ELK left to right.
 */
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import type { Box, Point } from "./layout.ts";
import { ellipsize, measure } from "./text.ts";
import { boardDocument, escape, n, statusClass, type SvgOptions } from "./svg.ts";
import type { Blueprint, BlueprintNode } from "./types.ts";

/** How many rows an end of a relation allows, as its marker draws it. */
export type End = "one" | "many" | "optional" | "some" | "none";

/** A placed table. */
export type DataTable = { id: string; node: BlueprintNode; outside: boolean; box: Box };

/** A placed relation between two tables. */
export type DataRelation = { id: string; from: string; to: string; fromEnd: End; toEnd: End; label: string; points: Point[] };

/** A data view placed. */
export type DataLayout = { id: string; owner?: BlueprintNode; title: string; w: number; h: number; tables: DataTable[]; relations: DataRelation[] };

const TABLE = { head: 34, row: 20, pad: 12, min: 170, max: 300, outsideH: 34 };

/** The id of the data view of the entities under `owner`, or of the root entities. */
export const dataViewId = (owner?: string): string => (owner === undefined ? "data" : `data.${owner}`);

/** Every data view: one per node with entity children, and `data` when roots are entities. */
export const dataViews = (blueprint: Blueprint): string[] => {
  const views: string[] = [];
  if (blueprint.roots.some((id) => blueprint.nodes[id]?.kind === "entity")) views.push(dataViewId());
  for (const node of Object.values(blueprint.nodes)) {
    if (node.children.some((id) => blueprint.nodes[id]?.kind === "entity")) views.push(dataViewId(node.id));
  }
  return views;
};

const endOf = (cardinality: string | undefined): End => {
  if (!cardinality) return "none";
  if (cardinality === "1") return "one";
  if (cardinality === "0..1") return "optional";
  if (cardinality === "1..*" || /^[1-9]\d*\.\.(\*|\d+)$/.test(cardinality)) return "some";
  return "many";
};

const fieldWidth = (name: string, type: string, key: boolean): number =>
  (key ? 26 : 0) + measure(name, { size: 12 }) + 16 + measure(type, { size: 11, mono: true });

/**
 * Place the data view of the entities under `owner` (the root entities when undefined).
 *
 * @param blueprint The merged model.
 * @param owner The parent whose entity children the view shows.
 * @returns The layout, or null when there are no such entities.
 */
export const layoutData = async (blueprint: Blueprint, owner?: string): Promise<DataLayout | null> => {
  const ownerNode = owner === undefined ? undefined : blueprint.nodes[owner];
  const ids = (ownerNode ? ownerNode.children : blueprint.roots).filter((id) => blueprint.nodes[id]?.kind === "entity");
  if (ids.length === 0) return null;
  const inside = new Set(ids);
  const outside: string[] = [];
  const pairs = new Map<string, DataRelation>();
  for (const id of ids) {
    for (const field of blueprint.nodes[id]!.fields) {
      if (!field.ref || blueprint.nodes[field.ref]?.kind !== "entity") continue;
      if (!inside.has(field.ref) && !outside.includes(field.ref)) outside.push(field.ref);
      const [a, b] = [id, field.ref].sort() as [string, string];
      const key = `${a}~${b}`;
      const relation = pairs.get(key) ?? { id: key, from: a, to: b, fromEnd: "none", toEnd: "none", label: "", points: [] };
      const near: End = endOf(field.cardinality);
      const far: End = field.key === "fk" ? "many" : "one";
      if (a === id) {
        relation.toEnd = near;
        if (relation.fromEnd === "none") relation.fromEnd = far;
      } else {
        relation.fromEnd = near;
        if (relation.toEnd === "none") relation.toEnd = far;
      }
      relation.label = relation.label ? `${relation.label}, ${field.name}` : field.name;
      pairs.set(key, relation);
    }
  }
  const sizeOf = (id: string, out: boolean): { w: number; h: number } => {
    const node = blueprint.nodes[id]!;
    const head = measure(node.name, { size: 13, weight: "bold" }) + TABLE.pad * 2 + 40;
    if (out) return { w: Math.min(TABLE.max, Math.max(140, head)), h: TABLE.outsideH };
    const rows = Math.max(0, ...node.fields.map((field) => fieldWidth(field.name, field.type ?? "", !!field.key))) + TABLE.pad * 2;
    return { w: Math.min(TABLE.max, Math.max(TABLE.min, head, rows)), h: TABLE.head + node.fields.length * TABLE.row + 8 };
  };
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.randomSeed": "1",
      "elk.spacing.nodeNode": "28",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.spacing.edgeNode": "16",
      "elk.spacing.edgeEdge": "10",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.separateConnectedComponents": "true",
      "elk.spacing.componentComponent": "32",
      "elk.aspectRatio": "1.6",
      "elk.padding": "[top=20,left=20,bottom=20,right=20]",
    },
    children: [...ids.map((id) => ({ id, ...sizeOf(id, false) })), ...outside.map((id) => ({ id, ...sizeOf(id, true) }))].map((item) => ({ id: item.id, width: item.w, height: item.h })),
    edges: [...pairs.values()].map((relation): ElkExtendedEdge => ({ id: relation.id, sources: [relation.from], targets: [relation.to] })),
  };
  const placed: ElkNode = await new ELK().layout(graph);
  const boxes = new Map((placed.children ?? []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0, w: child.width ?? 0, h: child.height ?? 0 }]));
  for (const edge of placed.edges ?? []) {
    const section = (edge as ElkExtendedEdge).sections?.[0];
    const relation = pairs.get(edge.id);
    if (section && relation) relation.points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
  }
  return {
    id: dataViewId(owner),
    ...(ownerNode ? { owner: ownerNode } : {}),
    title: ownerNode ? `${ownerNode.name}: data` : `${blueprint.title}: data`,
    w: placed.width ?? 0,
    h: placed.height ?? 0,
    tables: [
      ...ids.map((id) => ({ id, node: blueprint.nodes[id]!, outside: false, box: boxes.get(id)! })),
      ...outside.map((id) => ({ id, node: blueprint.nodes[id]!, outside: true, box: boxes.get(id)! })),
    ],
    relations: [...pairs.values()],
  };
};

/** The marker at the end of a relation: bars, a circle and a crow's foot, pointing into the table. */
const marker = (end: End, at: Point, before: Point): string => {
  if (end === "none") return "";
  const length = Math.hypot(at.x - before.x, at.y - before.y) || 1;
  const ux = (at.x - before.x) / length;
  const uy = (at.y - before.y) / length;
  const px = -uy;
  const py = ux;
  const point = (back: number, side: number): string => `${n(at.x - ux * back + px * side)} ${n(at.y - uy * back + py * side)}`;
  const bar = (back: number): string => `M${point(back, -6)} L${point(back, 6)}`;
  const parts: string[] = [];
  if (end === "many" || end === "some") parts.push(`M${point(12, 0)} L${point(0, -6)} M${point(12, 0)} L${point(0, 0)} M${point(12, 0)} L${point(0, 6)}`);
  if (end === "one") parts.push(bar(6), bar(11));
  if (end === "some") parts.push(bar(16));
  if (end === "optional") parts.push(bar(6));
  const circle = end === "optional" ? `<circle class="er-ring" cx="${n(at.x - ux * 15)}" cy="${n(at.y - uy * 15)}" r="4"/>` : "";
  return `<path class="er-end" d="${parts.join(" ")}"/>${circle}`;
};

/**
 * Draw a placed data view as a standalone SVG document.
 *
 * @param layout The placed view.
 * @param options The theme, the icon lookup and whether to leave the header out.
 * @returns The SVG markup.
 */
export const renderDataSvg = (layout: DataLayout, options: SvgOptions): string => {
  const parts: string[] = [];
  for (const relation of layout.relations) {
    if (relation.points.length < 2) continue;
    const points = relation.points;
    const d = `M${points.map((point) => `${n(point.x)} ${n(point.y)}`).join(" L")}`;
    parts.push(
      `<g class="link relation" data-id="${escape(relation.id)}"><title>${escape(relation.label)}</title><path class="edge" d="${d}"/>` +
        marker(relation.fromEnd, points[0]!, points[1]!) +
        marker(relation.toEnd, points[points.length - 1]!, points[points.length - 2]!) +
        `</g>`,
    );
  }
  for (const table of layout.tables) {
    const { box, node } = table;
    const store = node.tags.find((tag) => tag.startsWith("store:"))?.slice(6);
    if (table.outside) {
      parts.push(
        `<g class="node neighbor k-entity ${statusClass(node.status)}" data-id="${escape(node.id)}">` +
          `<rect class="ghost" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="8"/>` +
          `<text class="nb-name name" x="${n(box.x + TABLE.pad)}" y="${n(box.y + 21)}">${escape(node.name)}</text></g>`,
      );
      continue;
    }
    const rows = node.fields.map((field, index) => {
      const y = box.y + TABLE.head + index * TABLE.row + 14;
      const keyW = field.key ? 26 : 0;
      const type = ellipsize(field.type ?? "", box.w / 2 - TABLE.pad, { size: 11, mono: true });
      return (
        (index > 0 ? `<line class="divider" x1="${n(box.x + 1)}" x2="${n(box.x + box.w - 1)}" y1="${n(y - 14)}" y2="${n(y - 14)}"/>` : "") +
        (field.key ? `<text class="er-key er-${field.key}" x="${n(box.x + TABLE.pad)}" y="${n(y)}">${field.key.toUpperCase()}</text>` : "") +
        `<text class="er-field${field.key === "pk" ? " er-pk-name" : ""}" x="${n(box.x + TABLE.pad + keyW)}" y="${n(y)}">${escape(field.name)}</text>` +
        `<text class="er-type" x="${n(box.x + box.w - TABLE.pad)}" y="${n(y)}" text-anchor="end">${escape(type)}</text>`
      );
    });
    parts.push(
      `<g class="node table k-entity ${statusClass(node.status)}" data-id="${escape(node.id)}">` +
        `<rect class="card" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="10"/>` +
        `<path class="er-head" d="M${n(box.x)} ${n(box.y + TABLE.head)} L${n(box.x)} ${n(box.y + 10)} Q${n(box.x)} ${n(box.y)} ${n(box.x + 10)} ${n(box.y)} L${n(box.x + box.w - 10)} ${n(box.y)} Q${n(box.x + box.w)} ${n(box.y)} ${n(box.x + box.w)} ${n(box.y + 10)} L${n(box.x + box.w)} ${n(box.y + TABLE.head)} Z"/>` +
        `<text class="name" x="${n(box.x + TABLE.pad)}" y="${n(box.y + 22)}">${escape(node.name)}</text>` +
        (store ? `<text class="meta" x="${n(box.x + box.w - TABLE.pad)}" y="${n(box.y + 22)}" text-anchor="end">${escape(store)}</text>` : "") +
        rows.join("") +
        `</g>`,
    );
  }
  return boardDocument({
    id: layout.id,
    width: layout.w,
    height: layout.h,
    theme: options.theme,
    crumb: layout.owner ? `Data  ·  inside ${layout.owner.name}` : "Data",
    title: layout.title,
    ...(options.bare ? { bare: true } : {}),
    body: parts.join(""),
  });
};
