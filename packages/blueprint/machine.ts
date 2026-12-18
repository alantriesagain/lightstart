/**
 * @file A state machine drawn as a state diagram: states as rounded boxes, the initial state marked
 * by a dot leading into it, final states with a double border, transitions labelled
 * `on [guard] / action`, placed by ELK's layered algorithm left to right.
 */
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import type { Box, Point } from "./layout.ts";
import { measure, wrap } from "./text.ts";
import { arrowhead, boardDocument, escape, n, type SvgOptions } from "./svg.ts";
import type { Blueprint, BlueprintMachine, TransitionInput } from "./types.ts";

/** A machine with every state and transition placed. */
export type MachineLayout = {
  id: string;
  machine: BlueprintMachine;
  w: number;
  h: number;
  states: Record<string, Box>;
  start: Box;
  transitions: Array<{ transition: TransitionInput | null; points: Point[]; label?: Box; lines: string[] }>;
};

const STATE = { h: 38, pad: 18, min: 96, label: 11 };
const START = "\u0000start";

/** The id of a machine's view. */
export const machineViewId = (machine: string): string => `machine.${machine}`;

/** A transition written in full: its event, guard and action as `on [guard] / action`. */
export const transitionText = (transition: TransitionInput): string =>
  [transition.on ?? "", transition.guard ? `[${transition.guard}]` : "", transition.action ? `/ ${transition.action}` : ""].filter(Boolean).join(" ");

/** What a board writes on a transition: its event and guard, or its action when it has neither, in two lines at most. */
export const transitionLabel = (transition: TransitionInput): string[] => {
  const short = [transition.on ?? "", transition.guard ? `[${transition.guard}]` : ""].filter(Boolean).join(" ") || (transition.action ? `/ ${transition.action}` : "");
  return short ? wrap(short, 150, { size: STATE.label }, 2) : [];
};

/**
 * Place a state machine.
 *
 * @param blueprint The merged model.
 * @param id The machine's id.
 * @returns The layout, or null for an unknown machine.
 */
export const layoutMachine = async (blueprint: Blueprint, id: string): Promise<MachineLayout | null> => {
  const machine = blueprint.machines[id];
  if (!machine) return null;
  const known = new Set(machine.states.map((state) => state.id));
  const transitions = machine.transitions.filter((item) => known.has(item.from) && known.has(item.to));
  const edges: ElkExtendedEdge[] = transitions.map((transition, index) => {
    const label = transitionLabel(transition);
    const width = Math.max(0, ...label.map((line) => measure(line, { size: STATE.label }))) + 12;
    return {
      id: `t${index}`,
      sources: [transition.from],
      targets: [transition.to],
      ...(label.length ? { labels: [{ id: `t${index}:label`, text: label.join("\n"), width, height: label.length * 14 + 6 }] } : {}),
    };
  });
  if (known.has(machine.initial)) edges.push({ id: "start", sources: [START], targets: [machine.initial] });
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.randomSeed": "1",
      "elk.spacing.nodeNode": "28",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      "elk.spacing.edgeNode": "14",
      "elk.spacing.edgeEdge": "10",
      "elk.spacing.edgeLabel": "4",
      "elk.edgeLabels.inline": "true",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.padding": "[top=20,left=20,bottom=20,right=20]",
    },
    children: [
      { id: START, width: 14, height: 14 },
      ...machine.states.map((state) => ({
        id: state.id,
        width: Math.max(STATE.min, measure(state.label, { size: 13, weight: "bold" }) + STATE.pad * 2),
        height: STATE.h,
      })),
    ],
    edges,
  };
  const placed: ElkNode = await new ELK().layout(graph);
  const states: Record<string, Box> = {};
  let start: Box = { x: 0, y: 0, w: 0, h: 0 };
  for (const child of placed.children ?? []) {
    const box = { x: child.x ?? 0, y: child.y ?? 0, w: child.width ?? 0, h: child.height ?? 0 };
    if (child.id === START) start = box;
    else states[child.id] = box;
  }
  const routes = (placed.edges ?? []).map((edge) => {
    const section = (edge as ElkExtendedEdge).sections?.[0];
    const points = section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : [];
    const label = (edge as ElkExtendedEdge).labels?.[0];
    const index = edge.id === "start" ? -1 : Number(edge.id.slice(1));
    return {
      transition: index >= 0 ? transitions[index]! : null,
      points,
      ...(label ? { label: { x: label.x ?? 0, y: label.y ?? 0, w: label.width ?? 0, h: label.height ?? 0 } } : {}),
      lines: label?.text ? label.text.split("\n") : [],
    };
  });
  return { id: machineViewId(id), machine, w: placed.width ?? 0, h: placed.height ?? 0, states, start, transitions: routes };
};

const path = (points: Point[]): string => {
  if (points.length < 2) return "";
  const end = points[points.length - 1]!;
  const before = points[points.length - 2]!;
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const trimmed = { x: end.x - ((end.x - before.x) / length) * 7, y: end.y - ((end.y - before.y) / length) * 7 };
  return `M${points.slice(0, -1).map((point) => `${n(point.x)} ${n(point.y)}`).join(" L")} L${n(trimmed.x)} ${n(trimmed.y)}`;
};

/**
 * Draw a placed state machine as a standalone SVG document.
 *
 * @param layout The placed machine.
 * @param options The theme, the icon lookup and whether to leave the header out.
 * @param owner The name of the node whose lifecycle this is, for the breadcrumb.
 * @returns The SVG markup.
 */
export const renderMachineSvg = (layout: MachineLayout, options: SvgOptions, owner?: string): string => {
  const parts: string[] = [];
  for (const route of layout.transitions) {
    if (route.points.length < 2) continue;
    const end = route.points[route.points.length - 1]!;
    const before = route.points[route.points.length - 2]!;
    parts.push(`<g class="link transition"><path class="edge" d="${path(route.points)}"/>${arrowhead(end, before, false)}</g>`);
  }
  parts.push(`<circle class="initial" cx="${n(layout.start.x + 7)}" cy="${n(layout.start.y + 7)}" r="7"/>`);
  for (const state of layout.machine.states) {
    const box = layout.states[state.id];
    if (!box) continue;
    parts.push(
      `<g class="state-group" data-state="${escape(state.id)}">` +
        `<rect class="state" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="${n(box.h / 2)}"/>` +
        (state.final ? `<rect class="state-ring" x="${n(box.x + 3.5)}" y="${n(box.y + 3.5)}" width="${n(box.w - 7)}" height="${n(box.h - 7)}" rx="${n(box.h / 2 - 3.5)}"/>` : "") +
        `<text class="state-name" x="${n(box.x + box.w / 2)}" y="${n(box.y + box.h / 2 + 4.5)}" text-anchor="middle">${escape(state.label)}</text>` +
        `</g>`,
    );
  }
  for (const route of layout.transitions) {
    if (!route.label || !route.lines.length) continue;
    const box = route.label;
    parts.push(
      `<g class="link-label"><rect class="label" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="${n(Math.min(9, box.h / 2))}"/>` +
        route.lines.map((line, index) => `<text class="label-text" x="${n(box.x + box.w / 2)}" y="${n(box.y + 14 + index * 14)}" text-anchor="middle">${escape(line)}</text>`).join("") +
        `</g>`,
    );
  }
  return boardDocument({
    id: layout.id,
    width: layout.w,
    height: layout.h,
    theme: options.theme,
    crumb: owner ? `Lifecycle  ·  ${owner}` : "Lifecycle",
    title: layout.machine.title,
    ...(options.bare ? { bare: true } : {}),
    body: parts.join(""),
  });
};
