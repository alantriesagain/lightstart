/**
 * @file The inspector: everything the model says about the selected node (where it sits, what it
 * holds, what it talks to and what talks to it, its flows, lifecycle, decisions, milestone, source
 * and notes), or the links behind a selected edge. Every name in it leads to that node.
 */
import { KIND_ICONS } from "../svg.ts";
import { mapScene } from "../scene.ts";
import type { BlueprintLink, BlueprintNode, Status } from "../types.ts";
import { h, markdown, type Child } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, descendants, go, node, pathOf, routeTo, STATUS_LABEL, type Route } from "./state.ts";

const pill = (status: Status): Child => (status === "built" ? null : h("span.pill", { "data-status": status }, STATUS_LABEL[status]));

const nodeLink = (id: string): Child => {
  const target = node(id);
  if (!target) return h("code", {}, id);
  return h("a.node-link", { href: "#", "data-kind": target.kind, onclick: (event) => (event.preventDefault(), go(routeTo(id))) },
    icon(target.icon ?? KIND_ICONS[target.kind]),
    target.name,
  );
};

const section = (title: string, ...children: Child[]): Child => {
  const body = children.flat(Infinity as 1).filter((child) => child !== null && child !== undefined && child !== false);
  return body.length ? h("section.insp-section", {}, h("h3", {}, title), ...children) : null;
};

const linkRow = (link: BlueprintLink, other: string, direction: "out" | "in"): HTMLElement =>
  h("li.link-row", {},
    h("span.dir", { title: direction === "out" ? "talks to" : "used by" }, icon(direction === "out" ? "arrow-right" : "arrow-left")),
    h("div", {},
      h("div", {}, nodeLink(other), pill(link.status)),
      link.label || link.via
        ? h("div.link-meta", {}, link.label ?? "", link.via ? h("span.via", {}, link.via) : null, link.kind !== "uses" ? h("span.kind-tag", {}, link.kind) : null)
        : null,
    ),
  );

/** Links that touch `id` or anything inside it, with the end outside it. */
const linksAround = (id: string): { out: Array<[BlueprintLink, string]>; in: Array<[BlueprintLink, string]> } => {
  const inside = (candidate: string): boolean => pathOf(candidate).some((item) => item.id === id);
  const out: Array<[BlueprintLink, string]> = [];
  const into: Array<[BlueprintLink, string]> = [];
  for (const link of app.blueprint.links) {
    const fromInside = inside(link.from);
    const toInside = inside(link.to);
    if (fromInside && !toInside) out.push([link, link.to]);
    else if (toInside && !fromInside) into.push([link, link.from]);
  }
  return { out, in: into };
};

const nodePanel = (item: BlueprintNode): HTMLElement => {
  const blueprint = app.blueprint;
  const around = linksAround(item.id);
  const flows = Object.values(blueprint.flows).filter((flow) => flow.participants.some((id) => pathOf(id).some((p) => p.id === item.id)));
  const machines = Object.values(blueprint.machines).filter((machine) => machine.of === item.id);
  const decisions = Object.values(blueprint.decisions).filter((decision) => (decision.affects ?? []).includes(item.id));
  const milestone = item.milestone ? blueprint.milestones[item.milestone] : undefined;
  const inside = descendants(item.id);
  return h("div.insp", { "data-kind": item.kind },
    h("div.insp-head", {},
      h("div.kind-line", {}, h("span.kind-icon", {}, icon(item.icon ?? KIND_ICONS[item.kind])), h("span.kind", {}, item.kind), pill(item.status)),
      h("h2", {}, item.name),
      pathOf(item.id).length > 1
        ? h("nav.crumbs", {}, pathOf(item.id).slice(0, -1).map((step, index) => [index ? h("span.sep", {}, "›") : null, nodeLink(step.id)]))
        : null,
      item.tech ? h("div.tech", {}, item.tech) : null,
      item.summary ? h("p.summary", {}, item.summary) : null,
      inside > 0 || item.children.some((id) => node(id)?.kind === "entity")
        ? h("div.actions", {},
            inside > 0 ? h("button.primary", { onclick: () => go({ page: "map", focus: item.id }) }, `Open · ${inside} inside`, icon("chevron-right")) : null,
            item.children.some((id) => node(id)?.kind === "entity") ? h("button.secondary", { onclick: () => go({ page: "data", id: item.id }) }, icon("database"), "Data") : null)
        : null,
      item.kind === "entity" && item.parent ? h("div.actions", {}, h("button.secondary", { onclick: () => go({ page: "data", id: item.parent!, select: item.id }) }, icon("database"), "In its data view")) : null,
    ),
    item.notes ? section("Notes", markdown(item.notes)) : null,
    section("Inside", item.children.length ? h("ul.chips", {}, item.children.map((child) => h("li", {}, nodeLink(child)))) : null),
    item.fields.length
      ? section("Fields", h("table.fields", {}, item.fields.map((field) =>
          h("tr", {}, h("td", {}, field.name, field.key ? h("span.key", {}, field.key.toUpperCase()) : null), h("td.mono", {}, field.type ?? ""), h("td", {}, field.ref ? nodeLink(field.ref) : field.note ?? "")))))
      : null,
    section(`Talks to · ${around.out.length}`, around.out.length ? h("ul.links", {}, around.out.map(([link, other]) => linkRow(link, other, "out"))) : null),
    section(`Used by · ${around.in.length}`, around.in.length ? h("ul.links", {}, around.in.map(([link, other]) => linkRow(link, other, "in"))) : null),
    section("Flows", flows.length
      ? h("ul.plain", {}, flows.map((flow) => h("li", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "flows", id: flow.id })) }, flow.title), h("span.muted", {}, ` · ${flow.participants.length} parts`))))
      : null),
    section("Lifecycle", machines.length
      ? machines.map((machine) => h("div.machine", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "lifecycles", id: machine.id })) }, machine.title), h("div.states", {}, machine.states.map((state) => h("span.state", { class: state.final ? "final" : state.id === machine.initial ? "initial" : "" }, state.label)))))
      : null),
    section("Decisions", decisions.length
      ? h("ul.plain", {}, decisions.map((decision) => h("li", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "decisions", select: decision.id })) }, decision.title), h("p.muted", {}, decision.choice))))
      : null),
    section("Milestone", milestone ? h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "roadmap", select: milestone.id })) }, milestone.title) : null),
    section("Layer", item.layer && app.blueprint.layers[item.layer]
      ? h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "layers", select: item.id })) }, app.blueprint.layers[item.layer]!.title, item.side ? ` · ${item.side} side` : "")
      : null),
    section("Zones", item.zones.length ? h("ul.chips", {}, item.zones.map((zone) => h("li.chip", {}, blueprint.zones[zone]?.title ?? zone))) : null),
    section("Source", item.source.length ? h("ul.source", {}, item.source.map((path) => h("li", {}, icon("file-code"), h("code", {}, path)))) : null),
    item.tags.length ? section("Tags", h("ul.chips", {}, item.tags.map((tag) => h("li.chip", {}, tag)))) : null,
  );
};

const edgePanel = (focus: string | undefined, edge: string): HTMLElement | null => {
  const scene = mapScene(app.blueprint, focus);
  const drawn = scene?.edges.find((item) => item.id === edge);
  if (!drawn) return null;
  return h("div.insp",
    {},
    h("div.insp-head", {},
      h("div.kind-line", {}, h("span.kind", {}, drawn.links.length === 1 ? "Link" : `${drawn.links.length} links`)),
      h("h2.edge-title", {}, nodeLink(drawn.from), h("span.arrow", {}, icon(drawn.both ? "arrow-left-right" : "arrow-right")), nodeLink(drawn.to)),
    ),
    h("ul.links.detailed", {}, drawn.links.map((link) =>
      h("li.link-row", {},
        h("div", {},
          h("div", {}, nodeLink(link.from), h("span.arrow", {}, icon("arrow-right")), nodeLink(link.to), pill(link.status)),
          h("div.link-meta", {}, link.label ?? link.kind, link.via ? h("span.via", {}, link.via) : null),
          link.note ? h("p.muted", {}, link.note) : null,
        ),
      ))),
  );
};

/** The inspector for a route's selected node or edge, or null when nothing is selected. */
export const inspector = (route: Route): HTMLElement | null => {
  if (route.page === "flows" || route.page === "lifecycles" || route.page === "data" || route.page === "layers") return route.select && node(route.select) ? nodePanel(node(route.select)!) : null;
  if (route.page !== "map") return null;
  if (route.edge) return edgePanel(route.focus, route.edge);
  const item = node(route.select);
  return item ? nodePanel(item) : null;
};
