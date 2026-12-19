/**
 * @file The map page: one level's board on the canvas, its connections lit on hover, a click to
 * select a card or an edge, a double-click to open a card, and the move between levels drawn as a
 * zoom into the card that becomes the next level's frame (or out of it, going up).
 */
import { mapViewId } from "../scene.ts";
import { createCanvas, type Box } from "./canvas.ts";
import { h } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, changed, go, node, pathOf, routeTo, type Lens, type Route } from "./state.ts";

type MapRoute = Extract<Route, { page: "map" }>;

const boards = new Map<string, Promise<string>>();

/** A level's bare board, fetched once. */
const board = (view: string): Promise<string> => {
  let text = boards.get(view);
  if (!text) {
    text = fetch(`views/${encodeURIComponent(view)}.svg`).then((response) => {
      if (!response.ok) throw new Error(`${view}: ${response.status}`);
      return response.text();
    });
    boards.set(view, text);
  }
  return text;
};

const boxOf = (element: Element | null): Box | null => {
  if (!(element instanceof SVGGraphicsElement)) return null;
  const box = element.getBBox();
  return { x: box.x, y: box.y, w: box.width, h: box.height };
};

const cardSelector = (id: string): string => `g.node[data-id="${CSS.escape(id)}"] > rect`;
const FRAME = "g.focus > rect.frame";

const ends = (edge: string): [string, string] => {
  const at = edge.indexOf("->");
  return [edge.slice(0, at), edge.slice(at + 2)];
};

/** The map page: its element, and `show` to bring a route onto it. */
export type MapPage = { element: HTMLElement; show(route: MapRoute): Promise<void> };

/** Make the map page. */
export const createMapPage = (): MapPage => {
  const canvas = createCanvas();
  let view = "";
  let svg: SVGSVGElement | null = null;
  let loading: Promise<void> = Promise.resolve();
  let shown: string | undefined;
  let last: MapRoute | null = null;

  const lensButton = (lens: Lens, label: string, title: string): HTMLButtonElement =>
    h("button", {
      class: app.lens === lens ? "on" : "",
      title,
      "data-lens": lens,
      onclick: () => {
        app.lens = lens;
        changed();
      },
    }, label);

  const lenses = h("div.segmented", { role: "group", "aria-label": "Lens" });
  const tools = h(
    "div.map-tools",
    {},
    lenses,
    h("div.zoom", {},
      h("button", { title: "Zoom out", onclick: () => canvas.zoomBy(1 / 1.25) }, icon("minus")),
      h("button", { title: "Fit", onclick: () => void canvas.fit(undefined, 300) }, icon("maximize")),
      h("button", { title: "Zoom in", onclick: () => canvas.zoomBy(1.25) }, icon("plus")),
    ),
  );
  const hint = h("div.map-hint", {}, "Double-click a card to open it · Esc goes up");
  const element = h("section.map-page", {}, canvas.element, tools, hint);

  const mount = (text: string): void => {
    canvas.layer.innerHTML = text;
    svg = canvas.layer.querySelector("svg");
    if (!svg) return;
    canvas.setSize(Number(svg.getAttribute("width")), Number(svg.getAttribute("height")));
    for (const path of svg.querySelectorAll<SVGPathElement>("g.link > path.edge")) {
      const hit = path.cloneNode() as SVGPathElement;
      hit.setAttribute("class", "hit");
      path.parentNode?.insertBefore(hit, path);
    }
  };

  const visible = (item: Element): boolean => {
    const a = item.getBoundingClientRect();
    const b = canvas.element.getBoundingClientRect();
    return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom && a.width > 60;
  };

  const light = (id: string | null): void => {
    if (!svg) return;
    svg.classList.toggle("hl", id !== null);
    for (const item of svg.querySelectorAll(".on")) item.classList.remove("on");
    if (id === null) return;
    svg.querySelector(`[data-id="${CSS.escape(id)}"]`)?.classList.add("on");
    for (const link of svg.querySelectorAll<SVGGElement>("g.link, g.link-label")) {
      const [from, to] = ends(link.dataset["id"] ?? "");
      if (from !== id && to !== id) continue;
      link.classList.add("on");
      for (const end of [from, to]) svg.querySelector(`g[data-id="${CSS.escape(end)}"]`)?.classList.add("on");
    }
  };

  const mark = (route: MapRoute): void => {
    if (!svg) return;
    for (const item of svg.querySelectorAll(".sel")) item.classList.remove("sel");
    if (route.select) svg.querySelector(`g.node[data-id="${CSS.escape(route.select)}"], g.focus[data-id="${CSS.escape(route.select)}"]`)?.classList.add("sel");
    if (route.edge) for (const item of svg.querySelectorAll(`[data-id="${CSS.escape(route.edge)}"]`)) item.classList.add("sel");
    const flow = route.flow ? app.blueprint.flows[route.flow] : undefined;
    const ids = flow ? flow.participants : route.lit ?? [];
    svg.classList.toggle("flow-lit", ids.length > 0);
    for (const item of svg.querySelectorAll(".in-flow")) item.classList.remove("in-flow");
    if (!ids.length) return;
    const shown = new Map<string, string>();
    for (const card of svg.querySelectorAll<SVGGElement>("g.node")) shown.set(card.dataset["id"] ?? "", card.dataset["id"] ?? "");
    const cardOf = (id: string): string | undefined => pathOf(id).map((item) => item.id).reverse().find((candidate) => shown.has(candidate));
    const lit = new Set(ids.map(cardOf).filter((id): id is string => !!id));
    for (const id of lit) svg.querySelector(`g.node[data-id="${CSS.escape(id)}"]`)?.classList.add("in-flow");
    for (const link of svg.querySelectorAll<SVGGElement>("g.link, g.link-label")) {
      const [from, to] = ends(link.dataset["id"] ?? "");
      if (lit.has(from) && lit.has(to)) link.classList.add("in-flow");
    }
  };

  const transition = async (from: MapRoute | null, to: MapRoute): Promise<void> => {
    const next = board(mapViewId(to.focus));
    const opened = to.focus !== undefined && node(to.focus)?.parent === from?.focus && from !== null;
    const closed = from?.focus !== undefined && node(from.focus)?.parent === to.focus;
    const oldAnchor = opened ? svg?.querySelector(cardSelector(to.focus!)) : closed ? svg?.querySelector(FRAME) : null;
    let screen: DOMRect | null = null;
    if (oldAnchor && opened) {
      const box = boxOf(oldAnchor);
      if (box) {
        canvas.layer.classList.add("leaving");
        const rect = canvas.element.getBoundingClientRect();
        await canvas.focusOn(box, Math.min(rect.width / box.w, rect.height / box.h) * 0.7, 340);
      }
    }
    if (oldAnchor) screen = oldAnchor.getBoundingClientRect();
    mount(await next);
    canvas.layer.classList.remove("leaving");
    const newAnchor = opened ? svg?.querySelector(FRAME) : closed ? svg?.querySelector(cardSelector(from!.focus!)) : null;
    const box = boxOf(newAnchor ?? null);
    if (screen && box) {
      canvas.match(box, screen);
      canvas.layer.classList.add("arriving");
      requestAnimationFrame(() => canvas.layer.classList.remove("arriving"));
      await canvas.fit(undefined, 420);
    } else {
      await canvas.fit();
    }
  };

  canvas.layer.addEventListener("pointerover", (event) => {
    const target = (event.target as Element).closest("g.node, g.link, g.link-label");
    if (!target) return light(null);
    const id = (target as SVGGElement).dataset["id"] ?? "";
    if (target.matches("g.node")) light(id);
    else {
      light(null);
      svg?.classList.add("hl");
      for (const item of svg?.querySelectorAll(`[data-id="${CSS.escape(id)}"]`) ?? []) item.classList.add("on");
      for (const end of ends(id)) svg?.querySelector(`g[data-id="${CSS.escape(end)}"]`)?.classList.add("on");
    }
  });
  canvas.layer.addEventListener("pointerleave", () => light(null));

  canvas.element.addEventListener("click", (event) => {
    if (canvas.dragged()) return;
    const route = app.route;
    if (route.page !== "map") return;
    const target = (event.target as Element).closest("g.node, g.focus, g.link, g.link-label");
    const id = (target as SVGGElement | null)?.dataset["id"];
    const base: MapRoute = { page: "map", ...(route.focus ? { focus: route.focus } : {}), ...(route.flow ? { flow: route.flow } : {}) };
    if (!target || !id) go(base, true);
    else if (target.matches("g.link, g.link-label")) go({ ...base, edge: id }, true);
    else go({ ...base, select: id }, true);
  });

  canvas.element.addEventListener("dblclick", (event) => {
    const target = (event.target as Element).closest("g.node");
    const id = (target as SVGGElement | null)?.dataset["id"];
    if (!target || !id) return;
    if (target.classList.contains("neighbor")) go(routeTo(id));
    else if ((node(id)?.children.length ?? 0) > 0) go({ page: "map", focus: id });
  });

  return {
    element,
    async show(route) {
      lenses.replaceChildren(
        lensButton("all", "All", "Everything, built and planned"),
        lensButton("now", "Now", "What runs today; planned work faded"),
        lensButton("next", "Next", "Planned work; what runs today faded"),
      );
      element.dataset["lens"] = app.lens;
      const target = mapViewId(route.focus);
      if (target !== view) {
        const previous = view ? last : null;
        view = target;
        loading = loading.then(() => transition(previous, route)).catch((error: unknown) => {
          canvas.layer.replaceChildren(h("p.empty", {}, `This level could not be loaded: ${String(error)}`));
        });
      }
      last = route;
      await loading;
      mark(route);
      const selected = route.select ? svg?.querySelector(cardSelector(route.select)) : null;
      const box = boxOf(selected ?? null);
      if (box && selected && route.select !== shown && !visible(selected)) await canvas.focusOn(box, 0.9, 360);
      shown = route.select;
    },
  };
};

/** Go up one level from the map route, or to the top. */
export const up = (route: MapRoute): void => {
  if (route.select || route.edge) go({ page: "map", ...(route.focus ? { focus: route.focus } : {}) }, true);
  else if (route.focus) go({ page: "map", ...(node(route.focus)?.parent ? { focus: node(route.focus)!.parent! } : {}), select: route.focus });
};
