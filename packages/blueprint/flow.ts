/**
 * @file A flow drawn as a sequence diagram at a chosen depth of the tree: each participant deeper
 * than the depth is shown as its ancestor there, a message between two parts of the same lane is
 * folded away, and steps keep the numbers they have as written so a step means the same at every
 * depth. Lanes are spaced so every label fits; frames enclose the lanes their steps use. Pure.
 */
import { measure, wrap } from "./text.ts";
import { arrowhead, boardDocument, escape, KIND_ICONS, KIND_LABEL, lines, n, statusClass, tile, type SvgOptions } from "./svg.ts";
import type { Blueprint, BlueprintFlow, BlueprintNode, FlowStep } from "./types.ts";

/** A participant's column. */
export type FlowLane = { id: string; node: BlueprintNode; x: number; w: number; nameLines: string[]; meta: string };

/** One drawn row or box of a sequence diagram. */
export type FlowItem =
  | { kind: "message"; step: number; from: number; to: number; y: number; text: string; reply: boolean; async: boolean; via?: string }
  | { kind: "self"; step: number; lane: number; y: number; text: string; reply: boolean; async: boolean; via?: string }
  | { kind: "note"; from: number; to: number; y: number; h: number; lines: string[] }
  | { kind: "frame"; frame: string; label?: string; x1: number; x2: number; y1: number; y2: number; dividers: Array<{ y: number; label?: string }> };

/** A flow placed at a depth. */
export type FlowLayout = {
  id: string;
  flow: BlueprintFlow;
  depth: number;
  /** The deepest level any participant sits at; a depth at or past it shows the flow as written. */
  deepest: number;
  lanes: FlowLane[];
  items: FlowItem[];
  /** Messages folded away because both ends share a lane at this depth. */
  folded: number;
  w: number;
  h: number;
  headerH: number;
};

const LANE = { min: 124, max: 196, pad: 10, icon: 22, gap: 32, minGap: 150, margin: 28 };
const ROW = { message: 38, self: 52, noteLine: 15, tab: 30, branch: 26 };
const TEXT = { size: 12, number: 10.5, via: 10 };

/** The id of a flow's view. */
export const flowViewId = (flow: string): string => `flow.${flow}`;

/** The deepest tree level among a flow's participants. */
export const flowDeepest = (blueprint: Blueprint, flow: BlueprintFlow): number =>
  Math.max(0, ...flow.participants.map((id) => blueprint.nodes[id]?.depth ?? 0));

const laneOf = (blueprint: Blueprint, id: string, depth: number): string => {
  let at = blueprint.nodes[id];
  while (at && at.depth > depth && at.parent !== undefined) at = blueprint.nodes[at.parent];
  return at?.id ?? id;
};

type Planned =
  | { kind: "message"; step: number; from: string; to: string; text: string; reply: boolean; async: boolean; via?: string }
  | { kind: "note"; over: string[]; text: string }
  | { kind: "frame"; frame: string; label?: string; branches: Array<{ label?: string; items: Planned[] }> };

const isMessage = (step: FlowStep): step is Extract<FlowStep, { text: string }> => "text" in step;
const isNote = (step: FlowStep): step is Extract<FlowStep, { note: string }> => "note" in step;

const labelWidth = (item: { step: number; text: string; via?: string }): number =>
  measure(`${item.step}`, { size: TEXT.number, weight: "bold" }) + 6 + measure(item.text, { size: TEXT.size }) + (item.via ? 6 + measure(item.via, { size: TEXT.via }) : 0) + 24;

/**
 * Place a flow at a depth.
 *
 * @param blueprint The merged model.
 * @param id The flow's id.
 * @param depth The deepest tree level to show; Infinity shows the flow as written.
 * @returns The layout, or null for an unknown flow.
 */
export const layoutFlow = (blueprint: Blueprint, id: string, depth = Infinity): FlowLayout | null => {
  const flow = blueprint.flows[id];
  if (!flow) return null;
  const deepest = flowDeepest(blueprint, flow);
  const at = Math.min(depth, deepest);
  let step = 0;
  let folded = 0;

  const plan = (steps: FlowStep[]): Planned[] => {
    const out: Planned[] = [];
    for (const item of steps) {
      if (isMessage(item)) {
        step++;
        const from = laneOf(blueprint, item.from, at);
        const to = laneOf(blueprint, item.to, at);
        if (from === to && item.from !== item.to) {
          folded++;
          continue;
        }
        out.push({ kind: "message", step, from, to, text: item.text, reply: item.reply ?? false, async: item.async ?? false, ...(item.via ? { via: item.via } : {}) });
      } else if (isNote(item)) {
        const over = [...new Set((Array.isArray(item.over) ? item.over : [item.over]).map((target) => laneOf(blueprint, target, at)))];
        out.push({ kind: "note", over, text: item.note });
      } else {
        const branches = "branches" in item
          ? item.branches.map((branch) => ({ ...(branch.label ? { label: branch.label } : {}), items: plan(branch.steps) }))
          : [{ items: plan(item.steps) }];
        const kept = branches.filter((branch) => branch.items.some((child) => child.kind !== "note"));
        if (kept.length === 0) continue;
        out.push({ kind: "frame", frame: item.frame, ...("label" in item && item.label ? { label: item.label } : {}), branches: "branches" in item ? kept : branches });
      }
    }
    return out;
  };
  const planned = plan(flow.steps);

  const laneIds: string[] = [];
  const visit = (items: Planned[]): void => {
    for (const item of items) {
      if (item.kind === "frame") {
        for (const branch of item.branches) visit(branch.items);
        continue;
      }
      for (const end of item.kind === "message" ? [item.from, item.to] : item.over) if (!laneIds.includes(end)) laneIds.push(end);
    }
  };
  visit(planned);
  const index = new Map(laneIds.map((laneId, position) => [laneId, position]));

  const lanes: FlowLane[] = laneIds.map((laneId) => {
    const node = blueprint.nodes[laneId]!;
    const textW = LANE.max - LANE.pad * 2 - LANE.icon - 8;
    const nameLines = wrap(node.name, textW, { size: 12.5, weight: "bold" }, 2);
    const meta = [KIND_LABEL[node.kind], node.tech].filter(Boolean).join(" · ");
    const widest = Math.max(...nameLines.map((line) => measure(line, { size: 12.5, weight: "bold" })), Math.min(textW, measure(meta, { size: 10.5 })));
    const w = Math.min(LANE.max, Math.max(LANE.min, widest + LANE.pad * 2 + LANE.icon + 8));
    return { id: laneId, node, x: 0, w, nameLines, meta };
  });
  const headerH = Math.max(...lanes.map((lane) => 26 + lane.nameLines.length * 15), 44);

  const gaps = lanes.slice(1).map((lane, position) => Math.max(LANE.minGap, lanes[position]!.w / 2 + lane.w / 2 + LANE.gap));
  let rightRoom = 0;
  const nesting = (items: Planned[]): number =>
    Math.max(0, ...items.map((item) => (item.kind === "frame" ? 1 + Math.max(0, ...item.branches.map((branch) => nesting(branch.items))) : 0)));
  const widen = (items: Planned[]): void => {
    for (const item of items) {
      if (item.kind === "frame") {
        for (const branch of item.branches) widen(branch.items);
        continue;
      }
      if (item.kind !== "message") continue;
      const a = index.get(item.from)!;
      const b = index.get(item.to)!;
      const need = labelWidth(item);
      if (a === b) {
        if (a < gaps.length) gaps[a] = Math.max(gaps[a]!, need + 44);
        else rightRoom = Math.max(rightRoom, need + 44);
        continue;
      }
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const span = gaps.slice(lo, hi).reduce((sum, gap) => sum + gap, 0);
      if (span < need) for (let gap = lo; gap < hi; gap++) gaps[gap]! += (need - span) / (hi - lo);
    }
  };
  widen(planned);
  const outer = 22 + 10 * nesting(planned);
  let x = LANE.margin + Math.max(outer, lanes[0] ? lanes[0].w / 2 : 0);
  lanes.forEach((lane, position) => {
    if (position > 0) x += gaps[position - 1]!;
    lane.x = x;
  });

  const items: FlowItem[] = [];
  let y = headerH + 28;
  const spanOf = (list: Planned[]): [number, number] => {
    let lo = Infinity;
    let hi = -Infinity;
    const walk = (children: Planned[]): void => {
      for (const child of children) {
        const ends = child.kind === "message" ? [child.from, child.to] : child.kind === "note" ? child.over : [];
        for (const end of ends) {
          lo = Math.min(lo, index.get(end)!);
          hi = Math.max(hi, index.get(end)!);
        }
        if (child.kind === "frame") for (const branch of child.branches) walk(branch.items);
      }
    };
    walk(list);
    return [lo, hi];
  };
  const place = (list: Planned[]): void => {
    for (const item of list) {
      if (item.kind === "message") {
        const from = index.get(item.from)!;
        const to = index.get(item.to)!;
        const base = { step: item.step, y, text: item.text, reply: item.reply, async: item.async, ...(item.via ? { via: item.via } : {}) };
        if (from === to) {
          items.push({ kind: "self", lane: from, ...base });
          y += ROW.self;
        } else {
          items.push({ kind: "message", from, to, ...base });
          y += ROW.message;
        }
      } else if (item.kind === "note") {
        const ends = item.over.map((end) => index.get(end)!);
        const from = Math.min(...ends);
        const to = Math.max(...ends);
        const width = Math.max(150, Math.min(280, lanes[to]!.x - lanes[from]!.x + 120));
        const text = wrap(item.text, width - 20, { size: 11.5 });
        const h = text.length * ROW.noteLine + 14;
        items.push({ kind: "note", from, to, y, h, lines: text });
        y += h + 14;
      } else {
        const [lo, hi] = spanOf(item.branches.flatMap((branch) => branch.items));
        const pad = 22 + 10 * nesting(item.branches.flatMap((branch) => branch.items));
        const frameItem: Extract<FlowItem, { kind: "frame" }> = {
          kind: "frame",
          frame: item.frame,
          ...(item.label ?? item.branches[0]?.label ? { label: item.label ?? item.branches[0]!.label! } : {}),
          x1: lanes[lo]!.x - pad,
          x2: lanes[hi]!.x + pad + (item.branches.some((branch) => branch.items.some((child) => child.kind === "message" && child.from === child.to)) ? 60 : 0),
          y1: y + 4,
          y2: 0,
          dividers: [],
        };
        items.push(frameItem);
        y += 4 + ROW.tab;
        item.branches.forEach((branch, position) => {
          if (position > 0) {
            y += 2;
            frameItem.dividers.push({ y, ...(branch.label ? { label: branch.label } : {}) });
            y += ROW.branch;
          }
          place(branch.items);
        });
        y += 6;
        frameItem.y2 = y;
        y += 12;
      }
    }
  };
  place(planned);
  const last = lanes[lanes.length - 1];
  const w = (last ? last.x + Math.max(last.w / 2, outer) + rightRoom : 0) + LANE.margin;
  return { id: flowViewId(id), flow, depth: at, deepest, lanes, items, folded, w, h: y + 16, headerH };
};

const label = (item: { step: number; text: string; via?: string }, x: number, y: number, anchor: "middle" | "start"): string =>
  `<text class="msg-text" x="${n(x)}" y="${n(y)}" text-anchor="${anchor}"><tspan class="step-no">${item.step}</tspan><tspan dx="6">${escape(item.text)}</tspan>${item.via ? `<tspan class="via-text" dx="6">${escape(item.via)}</tspan>` : ""}</text>`;

const openHead = (x: number, y: number, dir: number): string =>
  `<path class="msg-head open" d="M${n(x - dir * 8)} ${n(y - 4.5)} L${n(x)} ${n(y)} L${n(x - dir * 8)} ${n(y + 4.5)}"/>`;

/**
 * Draw a placed flow as a standalone SVG document.
 *
 * @param layout The placed flow.
 * @param options The theme, the icon lookup and whether to leave the header out.
 * @returns The SVG markup.
 */
export const renderFlowSvg = (layout: FlowLayout, options: SvgOptions): string => {
  const parts: string[] = [];
  for (const item of layout.items) {
    if (item.kind !== "frame") continue;
    const kind = item.frame.toUpperCase();
    const tabW = measure(kind, { size: 10.5, weight: "bold" }) + 18;
    parts.push(
      `<g class="frame-group"><rect class="frame-box" x="${n(item.x1)}" y="${n(item.y1)}" width="${n(item.x2 - item.x1)}" height="${n(item.y2 - item.y1)}" rx="8"/>` +
        `<path class="frame-tab" d="M${n(item.x1)} ${n(item.y1 + 8)} Q${n(item.x1)} ${n(item.y1)} ${n(item.x1 + 8)} ${n(item.y1)} L${n(item.x1 + tabW)} ${n(item.y1)} L${n(item.x1 + tabW)} ${n(item.y1 + 12)} L${n(item.x1 + tabW - 8)} ${n(item.y1 + 20)} L${n(item.x1)} ${n(item.y1 + 20)} Z"/>` +
        `<text class="frame-kind" x="${n(item.x1 + 8)}" y="${n(item.y1 + 14)}">${kind}</text>` +
        (item.label ? `<text class="frame-label" x="${n(item.x1 + tabW + 8)}" y="${n(item.y1 + 14)}">[${escape(item.label)}]</text>` : "") +
        item.dividers
          .map((divider) =>
            `<line class="divider-line" x1="${n(item.x1)}" x2="${n(item.x2)}" y1="${n(divider.y)}" y2="${n(divider.y)}"/>` +
            (divider.label ? `<text class="frame-label" x="${n(item.x1 + 8)}" y="${n(divider.y + 16)}">[${escape(divider.label)}]</text>` : ""))
          .join("") +
        `</g>`,
    );
  }
  for (const lane of layout.lanes) parts.push(`<line class="lifeline" x1="${n(lane.x)}" x2="${n(lane.x)}" y1="${n(layout.headerH)}" y2="${n(layout.h - 8)}"/>`);
  for (const lane of layout.lanes) {
    const left = lane.x - lane.w / 2;
    const textX = left + LANE.pad + LANE.icon + 8;
    parts.push(
      `<g class="node lane-head k-${lane.node.kind} ${statusClass(lane.node.status)}" data-id="${escape(lane.id)}">` +
        `<rect class="lane" x="${n(left)}" y="0" width="${n(lane.w)}" height="${n(layout.headerH)}" rx="10"/>` +
        tile(options, lane.node.kind, lane.node.icon ?? KIND_ICONS[lane.node.kind], left + LANE.pad, (layout.headerH - 22) / 2) +
        lines("name", lane.nameLines, textX, layout.headerH / 2 - (lane.nameLines.length - 1) * 7.5 - 2, 15) +
        `<text class="meta" x="${n(textX)}" y="${n(layout.headerH / 2 + lane.nameLines.length * 7.5 + 6)}">${escape(lane.meta.length > 30 ? `${lane.meta.slice(0, 29)}…` : lane.meta)}</text>` +
        `</g>`,
    );
  }
  for (const item of layout.items) {
    if (item.kind === "message") {
      const from = layout.lanes[item.from]!.x;
      const to = layout.lanes[item.to]!.x;
      const dir = Math.sign(to - from);
      const lineY = item.y + 22;
      const end = to - dir * 1;
      parts.push(
        `<g class="msg-row" data-step="${item.step}">` +
          label(item, (from + to) / 2, item.y + 14, "middle") +
          `<path class="msg${item.reply ? " reply" : ""}" d="M${n(from)} ${n(lineY)} L${n(end - (item.async ? 0 : dir * 8))} ${n(lineY)}"/>` +
          (item.async ? openHead(end, lineY, dir) : arrowhead({ x: end, y: lineY }, { x: from, y: lineY }, false).replace('class="head"', 'class="msg-head"')) +
          `</g>`,
      );
    } else if (item.kind === "self") {
      const x = layout.lanes[item.lane]!.x;
      const top = item.y + 20;
      parts.push(
        `<g class="msg-row" data-step="${item.step}">` +
          label(item, x + 38, top + 14, "start") +
          `<path class="msg${item.reply ? " reply" : ""}" d="M${n(x)} ${n(top)} L${n(x + 28)} ${n(top)} L${n(x + 28)} ${n(top + 20)} L${n(x + 8)} ${n(top + 20)}"/>` +
          arrowhead({ x: x + 1, y: top + 20 }, { x: x + 28, y: top + 20 }, false).replace('class="head"', 'class="msg-head"') +
          `</g>`,
      );
    } else if (item.kind === "note") {
      const from = layout.lanes[item.from]!.x;
      const to = layout.lanes[item.to]!.x;
      const width = Math.max(150, Math.min(280, to - from + 120));
      const left = (from + to) / 2 - width / 2;
      parts.push(
        `<g class="note"><rect class="note-box" x="${n(left)}" y="${n(item.y)}" width="${n(width)}" height="${n(item.h)}" rx="6"/>` +
          lines("note-text", item.lines, left + 10, item.y + 18, ROW.noteLine) +
          `</g>`,
      );
    }
  }
  const crumb = layout.depth < layout.deepest ? `Flow  ·  shown at depth ${layout.depth + 1} of ${layout.deepest + 1}` : "Flow";
  return boardDocument({
    id: layout.id,
    width: layout.w,
    height: layout.h,
    theme: options.theme,
    crumb,
    title: layout.flow.title,
    ...(options.bare ? { bare: true } : {}),
    body: parts.join(""),
  });
};
