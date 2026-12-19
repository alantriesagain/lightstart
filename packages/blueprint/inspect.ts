/**
 * @file `light blueprint:inspect <id>`: one node described with its place in the tree and every
 * record that names it. Pure.
 */
import type { Blueprint, BlueprintLink, BlueprintNode } from "./types.ts";

const fieldText = (field: BlueprintNode["fields"][number]): string => {
  const bits = [`\`${field.name}\``];
  if (field.type !== undefined) bits.push(field.type);
  if (field.key !== undefined) bits.push(`(${field.key})`);
  if (field.optional) bits.push("optional");
  if (field.ref !== undefined) {
    const cardinality = field.cardinality !== undefined ? ` [${field.cardinality}]` : "";
    bits.push(`→ \`${field.ref}\`${cardinality}`);
  } else if (field.cardinality !== undefined) {
    bits.push(`[${field.cardinality}]`);
  }
  if (field.note !== undefined) bits.push(`— ${field.note}`);
  return bits.join(" ");
};

const linkText = (direction: string, other: string, link: BlueprintLink): string => {
  const bits = [`${direction} ${other}`];
  if (link.label !== undefined) bits.push(`"${link.label}"`);
  const details: string[] = [link.kind];
  if (link.via !== undefined) details.push(`via ${link.via}`);
  bits.push(`(${details.join(", ")})`);
  bits.push(`[${link.status}]`);
  return bits.join(" ");
};

/**
 * Describe one node of the blueprint as plain text, including its place in the tree, its fields
 * and every link, flow, machine, decision and tour that touches it.
 *
 * @param blueprint The merged model.
 * @param id The node id to inspect.
 * @returns The description, or null when no node has that id.
 */
export const inspectNode = (blueprint: Blueprint, id: string): string | null => {
  const node = blueprint.nodes[id];
  if (!node) return null;
  const lines: string[] = [];
  lines.push(`${node.name} (${node.id})`);
  lines.push(`${node.kind} · ${node.status}`);

  const path: string[] = [];
  const seen = new Set<string>();
  let current: BlueprintNode | undefined = node;
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(`${current.name} (\`${current.id}\`)`);
    current = current.parent !== undefined ? blueprint.nodes[current.parent] : undefined;
  }
  lines.push(`path: ${path.join(" > ")}`);

  if (node.summary !== undefined) lines.push(`summary: ${node.summary}`);
  if (node.tech !== undefined) lines.push(`tech: ${node.tech}`);
  if (node.milestone !== undefined) lines.push(`milestone: ${node.milestone}`);
  if (node.layer !== undefined) {
    const layer = blueprint.layers[node.layer];
    lines.push(`layer: ${layer ? layer.title : node.layer}${node.side !== undefined ? ` · ${node.side}` : ""}`);
  }
  if (node.zones.length > 0) lines.push(`zones: ${node.zones.join(", ")}`);
  if (node.tags.length > 0) lines.push(`tags: ${node.tags.join(", ")}`);
  if (node.source.length > 0) lines.push(`source: ${node.source.join(", ")}`);

  if (node.fields.length > 0) {
    lines.push("fields:");
    for (const field of node.fields) lines.push(`  - ${fieldText(field)}`);
  }

  if (node.children.length > 0) lines.push(`children: ${node.children.join(", ")}`);

  const out = blueprint.links.filter((link) => link.from === id);
  if (out.length > 0) {
    lines.push("links out:");
    for (const link of out) lines.push(`  - ${linkText("->", link.to, link)}`);
  }

  const incoming = blueprint.links.filter((link) => link.to === id);
  if (incoming.length > 0) {
    lines.push("links in:");
    for (const link of incoming) lines.push(`  - ${linkText("<-", link.from, link)}`);
  }

  const flows = Object.values(blueprint.flows).filter((flow) => flow.participants.includes(id));
  if (flows.length > 0) lines.push(`flows: ${flows.map((flow) => `${flow.id} (${flow.title})`).join(", ")}`);

  const machines = Object.values(blueprint.machines).filter((machine) => machine.of === id);
  if (machines.length > 0) lines.push(`machines: ${machines.map((machine) => `${machine.id} (${machine.title})`).join(", ")}`);

  const decisions = Object.values(blueprint.decisions).filter((decision) => (decision.affects ?? []).includes(id));
  if (decisions.length > 0) lines.push(`decisions: ${decisions.map((decision) => `${decision.id} (${decision.title})`).join(", ")}`);

  const tours = Object.values(blueprint.tours).filter((tour) =>
    tour.steps.some((step) => step.focus === id || (step.highlight ?? []).includes(id)),
  );
  if (tours.length > 0) lines.push(`tours: ${tours.map((tour) => `${tour.id} (${tour.title})`).join(", ")}`);

  if (node.notes !== undefined) {
    lines.push("notes:");
    lines.push(node.notes);
  }

  return lines.join("\n");
};
