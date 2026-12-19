/**
 * @file The flows and lifecycles pages: the lists, a flow drawn live at the depth the reader picks
 * (its steps keep their numbers at every depth), a state machine's prebuilt board, and the panels
 * beside them with the steps in order and the transitions in full.
 */
import { flowDeepest, layoutFlow, renderFlowSvg } from "../flow.ts";
import { transitionText } from "../machine.ts";
import { KIND_ICONS } from "../svg.ts";
import type { BlueprintFlow, FlowStep } from "../types.ts";
import { createCanvas } from "./canvas.ts";
import { h, type Child } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, go, node, pathOf, routeTo, STATUS_LABEL, type Route } from "./state.ts";

type FlowRoute = Extract<Route, { page: "flows" }>;
type LifecycleRoute = Extract<Route, { page: "lifecycles" }>;

const nodeLink = (id: string): Child => {
  const target = node(id);
  if (!target) return h("code", {}, id);
  return h("a.node-link", { href: "#", "data-kind": target.kind, onclick: (event) => (event.preventDefault(), go(routeTo(id))) }, icon(target.icon ?? KIND_ICONS[target.kind]), target.name);
};

/**
 * The map level that shows a flow best: the one where the most participants are separate cards,
 * the deeper one on a tie; undefined for the top level.
 */
export const flowHome = (flow: BlueprintFlow): string | undefined => {
  const paths = flow.participants.map((id) => pathOf(id).map((item) => item.id));
  const candidates = new Set<string | undefined>([undefined]);
  for (const path of paths) for (const id of path.slice(0, -1)) candidates.add(id);
  let best: string | undefined;
  let bestCount = -1;
  let bestDepth = -1;
  for (const focus of candidates) {
    const cards = new Set<string>();
    for (const path of paths) {
      const at = focus === undefined ? 0 : path.indexOf(focus) + 1;
      if (focus !== undefined && at === 0) continue;
      if (path[at] !== undefined) cards.add(path[at]!);
    }
    const depth = focus === undefined ? 0 : pathOf(focus).length;
    if (cards.size > bestCount || (cards.size === bestCount && depth > bestDepth)) {
      best = focus;
      bestCount = cards.size;
      bestDepth = depth;
    }
  }
  return best;
};

/** The flows list. */
export const flowsList = (): HTMLElement =>
  h("article.page", {},
    h("h1", {}, "Flows"),
    h("p.lede", {}, "How the parts work together, step by step. Each flow can be read at any depth of the map."),
    h("ul.entries", {}, Object.values(app.blueprint.flows).map((flow) =>
      h("li.entry", { "data-status": flow.status },
        h("div.entry-head", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "flows", id: flow.id })) }, h("strong", {}, flow.title)),
          flow.status !== "built" ? h("span.pill", { "data-status": flow.status }, STATUS_LABEL[flow.status]) : null),
        flow.summary ? h("p", {}, flow.summary) : null,
        h("ul.chips", {}, flow.participants.map((id) => h("li", {}, nodeLink(id)))),
      ))),
  );

/** The lifecycles list. */
export const lifecyclesList = (): HTMLElement =>
  h("article.page", {},
    h("h1", {}, "Lifecycles"),
    h("p.lede", {}, "The states a part moves through, and what moves it."),
    h("ul.entries", {}, Object.values(app.blueprint.machines).map((machine) =>
      h("li.entry", {},
        h("div.entry-head", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "lifecycles", id: machine.id })) }, h("strong", {}, machine.title)),
          machine.of ? h("span.muted", {}, "of ", nodeLink(machine.of)) : null),
        machine.summary ? h("p", {}, machine.summary) : null,
        h("div.states", {}, machine.states.map((state) => h("span.state", { class: state.final ? "final" : state.id === machine.initial ? "initial" : "" }, state.label))),
      ))),
  );

/** A drawing page: the canvas with the board and the controls over it. */
export type BoardPage = { element: HTMLElement; show(route: Route): Promise<void> };

/** The flow page: a flow drawn at the chosen depth, lanes clickable. */
export const createFlowPage = (): BoardPage => {
  const canvas = createCanvas();
  const controls = h("div.map-tools");
  const element = h("section.map-page", {}, canvas.element, controls);
  let drawn = "";
  canvas.element.addEventListener("click", (event) => {
    if (canvas.dragged() || app.route.page !== "flows") return;
    const lane = (event.target as Element).closest("g.node") as SVGGElement | null;
    const route = app.route;
    go({ page: "flows", ...(route.id ? { id: route.id } : {}), ...(route.depth ? { depth: route.depth } : {}), ...(lane?.dataset["id"] ? { select: lane.dataset["id"] } : {}) }, true);
  });
  return {
    element,
    async show(route) {
      if (route.page !== "flows" || !route.id) return;
      const flow = app.blueprint.flows[route.id];
      if (!flow) return;
      const deepest = flowDeepest(app.blueprint, flow);
      const depth = route.depth ? Math.min(route.depth - 1, deepest) : deepest;
      controls.replaceChildren(
        h("div.segmented", { role: "group", "aria-label": "Detail" },
          h("span.seg-label", {}, "Detail"),
          Array.from({ length: deepest + 1 }, (_, level) =>
            h("button", { class: level === depth ? "on" : "", title: level === deepest ? "As written" : `Parts at depth ${level + 1}`, onclick: () => go({ page: "flows", id: flow.id, ...(level === deepest ? {} : { depth: level + 1 }) }, true) },
              level === deepest ? "All" : String(level + 1)))),
        h("div.zoom", {}, h("button", { title: "Show on the map", onclick: () => go({ page: "map", ...(flowHome(flow) ? { focus: flowHome(flow)! } : {}), flow: flow.id }) }, icon("map"))),
      );
      const key = `${flow.id}@${depth}`;
      if (key !== drawn) {
        const layout = layoutFlow(app.blueprint, flow.id, depth)!;
        canvas.layer.innerHTML = renderFlowSvg(layout, { theme: "light", icon: (name) => app.icons[name], bare: true });
        canvas.setSize(layout.w, layout.h);
        await canvas.fit(undefined, 0, 0.8);
        drawn = key;
      }
      for (const item of canvas.layer.querySelectorAll(".sel")) item.classList.remove("sel");
      if (route.select) canvas.layer.querySelector(`g.node[data-id="${CSS.escape(route.select)}"]`)?.classList.add("sel");
    },
  };
};

/**
 * A page drawing one prebuilt board (a lifecycle or a data view) from \`views/<id>.svg\`; a click on a
 * drawn node selects it.
 */
export const createBoardPage = (viewOf: (route: Route) => string | undefined): BoardPage => {
  const canvas = createCanvas();
  const element = h("section.map-page", {}, canvas.element);
  let drawn = "";
  canvas.element.addEventListener("click", (event) => {
    const route = app.route;
    if (canvas.dragged() || (route.page !== "lifecycles" && route.page !== "data")) return;
    const target = (event.target as Element).closest("g.node") as SVGGElement | null;
    const select = target?.dataset["id"];
    go({ page: route.page, ...(route.id ? { id: route.id } : {}), ...(select ? { select } : {}) }, true);
  });
  return {
    element,
    async show(route) {
      const view = viewOf(route);
      if (!view) return;
      if (view !== drawn) {
        drawn = view;
        const response = await fetch(`views/${encodeURIComponent(view)}.svg`);
        canvas.layer.innerHTML = response.ok ? await response.text() : "";
        const svg = canvas.layer.querySelector("svg");
        if (svg) canvas.setSize(Number(svg.getAttribute("width")), Number(svg.getAttribute("height")));
        await canvas.fit(undefined, 0, 0.7);
      }
      for (const item of canvas.layer.querySelectorAll(".sel")) item.classList.remove("sel");
      if ("select" in route && route.select) canvas.layer.querySelector(`g.node[data-id="${CSS.escape(route.select)}"]`)?.classList.add("sel");
    },
  };
};

/** The data list: every group of entities, with what it holds. */
export const dataList = (): HTMLElement => {
  const owners = Object.values(app.blueprint.nodes).filter((item) => item.children.some((id) => node(id)?.kind === "entity"));
  return h("article.page", {},
    h("h1", {}, "Data"),
    h("p.lede", {}, "What the system keeps: each group of entities with its fields and the relations between them."),
    h("ul.entries", {}, owners.map((owner) => {
      const entities = owner.children.filter((id) => node(id)?.kind === "entity");
      return h("li.entry", {},
        h("div.entry-head", {}, h("a", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "data", id: owner.id })) }, h("strong", {}, owner.name)),
          h("span.muted", {}, `${entities.length} entit${entities.length === 1 ? "y" : "ies"}`)),
        owner.summary ? h("p", {}, owner.summary) : null,
        h("ul.chips", {}, entities.map((id) => h("li", {}, nodeLink(id)))),
      );
    })),
  );
};

const stepRows = (steps: FlowStep[], counter: { n: number }, depth: number): Child[] =>
  steps.map((step): Child => {
    if ("text" in step) {
      counter.n++;
      return h("li.step", { style: `--indent:${depth}` },
        h("span.step-n", {}, String(counter.n)),
        h("div", {}, h("div.step-ends", {}, nodeLink(step.from), h("span.arrow", {}, icon("arrow-right")), nodeLink(step.to)),
          h("div.step-text", {}, step.text, step.via ? h("span.via", {}, step.via) : null, step.reply ? h("span.kind-tag", {}, "reply") : null, step.async ? h("span.kind-tag", {}, "async") : null)));
    }
    if ("note" in step) return h("li.step.note-step", { style: `--indent:${depth}` }, h("span.step-n", {}, "✎"), h("div.step-text", {}, step.note));
    const branches = "branches" in step ? step.branches : [{ label: step.label, steps: step.steps }];
    return branches.map((branch, index) => [
      h("li.step.frame-step", { style: `--indent:${depth}` }, h("span.frame-kind-tag", {}, index === 0 ? step.frame : "else"), branch.label ? h("span.muted", {}, `[${branch.label}]`) : null),
      stepRows(branch.steps, counter, depth + 1),
    ]);
  });

/** The side panel of a flow: what it is and its steps in order. */
export const flowPanel = (route: FlowRoute): HTMLElement | null => {
  const flow = route.id ? app.blueprint.flows[route.id] : undefined;
  if (!flow) return null;
  return h("div.insp",
    {},
    h("div.insp-head", {},
      h("div.kind-line", {}, h("span.kind", {}, "Flow"), flow.status !== "built" ? h("span.pill", { "data-status": flow.status }, STATUS_LABEL[flow.status]) : null),
      h("h2", {}, flow.title),
      flow.summary ? h("p.summary", {}, flow.summary) : null,
    ),
    h("section.insp-section", {}, h("h3", {}, "Steps"), h("ol.steps", {}, stepRows(flow.steps, { n: 0 }, 0))),
  );
};

/** The side panel of a lifecycle: its owner, states and every transition in full. */
export const lifecyclePanel = (route: LifecycleRoute): HTMLElement | null => {
  const machine = route.id ? app.blueprint.machines[route.id] : undefined;
  if (!machine) return null;
  const label = (id: string): string => machine.states.find((state) => state.id === id)?.label ?? id;
  return h("div.insp",
    {},
    h("div.insp-head", {},
      h("div.kind-line", {}, h("span.kind", {}, "Lifecycle")),
      h("h2", {}, machine.title),
      machine.of ? h("div", {}, nodeLink(machine.of)) : null,
      machine.summary ? h("p.summary", {}, machine.summary) : null,
    ),
    h("section.insp-section", {}, h("h3", {}, "Transitions"),
      h("ul.plain", {}, machine.transitions.map((transition) =>
        h("li", {}, h("strong", {}, label(transition.from)), h("span.arrow", {}, icon("arrow-right")), h("strong", {}, label(transition.to)),
          h("p.muted", {}, transitionText(transition) || "—"))))),
    machine.states.some((state) => state.note)
      ? h("section.insp-section", {}, h("h3", {}, "States"), h("ul.plain", {}, machine.states.filter((state) => state.note).map((state) => h("li", {}, h("strong", {}, state.label), h("p.muted", {}, state.note!)))))
      : null,
  );
};
