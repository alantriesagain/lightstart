/**
 * @file The explorer's reading pages: the overview (what the system is, its picture, where it is
 * heading, what was decided, where to start), the decisions, and the roadmap with what each
 * milestone touches.
 */
import { KIND_ICONS } from "../svg.ts";
import type { NodeKind, Status } from "../types.ts";
import { h, markdown, type Child } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, go, node, PLANNED, routeTo, STATUS_LABEL } from "./state.ts";
import { toursSection } from "./tours.ts";

const STATUS_ORDER: Status[] = ["built", "building", "decided", "next", "later", "retired"];

const nodeLink = (id: string): Child => {
  const target = node(id);
  if (!target) return h("code", {}, id);
  return h("a.node-link", { href: "#", "data-kind": target.kind, onclick: (event) => (event.preventDefault(), go(routeTo(id))) },
    icon(target.icon ?? KIND_ICONS[target.kind]),
    target.name,
  );
};

const statusBar = (): HTMLElement => {
  const nodes = Object.values(app.blueprint.nodes).filter((item) => item.kind !== "group");
  const counts = new Map<Status, number>();
  for (const item of nodes) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
  return h("div.status-bar", {},
    h("div.track", {}, STATUS_ORDER.filter((status) => counts.get(status)).map((status) =>
      h("span", { "data-status": status, style: `flex:${counts.get(status)}`, title: `${STATUS_LABEL[status]}: ${counts.get(status)}` }))),
    h("div.legend", {}, STATUS_ORDER.filter((status) => counts.get(status)).map((status) =>
      h("span", { "data-status": status }, h("i"), `${STATUS_LABEL[status]} ${counts.get(status)}`))),
  );
};

/** What a milestone names: nodes, links and flows, as node links. */
const touches = (milestone: string): string[] => {
  const ids = new Set<string>();
  for (const item of Object.values(app.blueprint.nodes)) if (item.milestone === milestone) ids.add(item.id);
  for (const link of app.blueprint.links) if (link.milestone === milestone) (ids.add(link.from), ids.add(link.to));
  return [...ids];
};

/** The overview page. */
export const overviewPage = (): HTMLElement => {
  const blueprint = app.blueprint;
  const kinds = new Map<NodeKind, number>();
  for (const item of Object.values(blueprint.nodes)) kinds.set(item.kind, (kinds.get(item.kind) ?? 0) + 1);
  const systems = blueprint.roots.map((id) => blueprint.nodes[id]!).filter((item) => item.children.length > 0);
  const milestones = Object.values(blueprint.milestones).filter((item) => item.status !== "done");
  const decisions = Object.values(blueprint.decisions).filter((item) => item.status !== "superseded");
  return h("article.page.overview", {},
    h("header.hero", {},
      h("h1", {}, blueprint.title),
      blueprint.summary ? h("p.lede", {}, blueprint.summary) : null,
      h("div.stats", {},
        (["system", "container", "component", "store", "external", "person"] as NodeKind[]).filter((kind) => kinds.get(kind)).map((kind) =>
          h("div.stat", { "data-kind": kind }, h("strong", {}, String(kinds.get(kind))), h("span", {}, icon(KIND_ICONS[kind]), `${kind}${kinds.get(kind) === 1 ? "" : "s"}`))),
        h("div.stat", {}, h("strong", {}, String(blueprint.links.length)), h("span", {}, icon("arrow-left-right"), "links")),
      ),
      statusBar(),
    ),
    toursSection(),
    h("section.picture", {},
      h("div.section-head", {}, h("h2", {}, "The whole picture"), h("button.primary", { onclick: () => go({ page: "map" }) }, "Open the map", icon("chevron-right"))),
      h("button.thumb", { onclick: () => go({ page: "map" }), title: "Open the map" }, h("img", { src: `svg/map.${app.theme}.svg`, alt: `The ${blueprint.title} map` })),
    ),
    systems.length
      ? h("section", {},
          h("h2", {}, "Start here"),
          systems.map((system) => h("div.start", {},
            h("p.muted", {}, `Inside ${system.name}`),
            h("div.cards", {}, system.children.map((id) => {
              const child = blueprint.nodes[id]!;
              return h("button.card", { "data-kind": child.kind, "data-status": child.status, onclick: () => go(child.children.length ? { page: "map", focus: id } : routeTo(id)) },
                h("span.kind-line", {}, icon(child.icon ?? KIND_ICONS[child.kind]), h("span.kind", {}, child.kind), PLANNED.has(child.status) ? h("span.pill", { "data-status": child.status }, STATUS_LABEL[child.status]) : null),
                h("strong", {}, child.name),
                child.summary ? h("span.summary", {}, child.summary) : null,
              );
            })),
          )),
        )
      : null,
    milestones.length
      ? h("section", {},
          h("div.section-head", {}, h("h2", {}, "Where it is heading"), h("button", { onclick: () => go({ page: "roadmap" }) }, "Roadmap", icon("chevron-right"))),
          h("ol.timeline", {}, milestones.slice(0, 6).map((item) =>
            h("li", { "data-status": item.status },
              h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "roadmap", select: item.id })) }, item.title),
              h("span.muted", {}, `${item.status}${touches(item.id).length ? ` · ${touches(item.id).length} parts` : ""}`)))),
        )
      : null,
    decisions.length
      ? h("section", {},
          h("div.section-head", {}, h("h2", {}, "Decisions"), h("button", { onclick: () => go({ page: "decisions" }) }, "All decisions", icon("chevron-right"))),
          h("ul.decisions", {}, decisions.slice(0, 5).map((item) =>
            h("li", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "decisions", select: item.id })) }, item.title), h("p", {}, item.choice)))),
        )
      : null,
  );
};

/** The decisions page, the selected one open. */
export const decisionsPage = (select?: string): HTMLElement =>
  h("article.page", {},
    h("h1", {}, "Decisions"),
    h("p.lede", {}, "What was decided, why, and the parts each decision shapes."),
    h("div.entries", {}, Object.values(app.blueprint.decisions).map((item) =>
      h("details.entry", { open: item.id === select || !select, id: `d-${item.id}`, "data-status": item.status },
        h("summary", {}, h("strong", {}, item.title), h("span.muted", {}, [item.date, item.status].filter(Boolean).join(" · "))),
        h("div.entry-body", {},
          h("p", {}, h("b", {}, "Choice: "), item.choice),
          item.context ? h("div", {}, h("b", {}, "Context"), markdown(item.context)) : null,
          item.consequences ? h("div", {}, h("b", {}, "Consequences"), markdown(item.consequences)) : null,
          item.affects?.length ? h("ul.chips", {}, item.affects.map((id) => h("li", {}, nodeLink(id)))) : null,
        )))),
  );

/** The roadmap page: milestones in order, each with what it touches. */
export const roadmapPage = (select?: string): HTMLElement =>
  h("article.page", {},
    h("h1", {}, "Roadmap"),
    h("p.lede", {}, "Milestones in order. Parts marked Next, Decided or Later on the map belong to one of these."),
    h("ol.entries.roadmap", {}, Object.values(app.blueprint.milestones).map((item) => {
      const ids = touches(item.id);
      return h("li.entry", { id: `m-${item.id}`, "data-status": item.status, class: item.id === select ? "selected" : "" },
        h("div.entry-head", {}, h("span.pill", { "data-milestone": item.status }, item.status), h("strong", {}, item.title), item.date ? h("span.muted", {}, item.date) : null),
        item.summary ? h("p", {}, item.summary) : null,
        ids.length ? h("ul.chips", {}, ids.map((id) => h("li", {}, nodeLink(id)))) : null,
      );
    })),
  );
