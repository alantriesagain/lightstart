/**
 * @file The layers page: the rings board, a part's outward links drawn while the pointer is on it
 * or for every part with the toggle, a click to select a part, and the side panel with the rings,
 * what each holds, and every link that points outward.
 */
import { LAYERS_VIEW, layerMemberOf, layerMembers, outwardLinks } from "../layers.ts";
import { KIND_ICONS } from "../svg.ts";
import { createCanvas } from "./canvas.ts";
import { h, type Child } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, go, node, routeTo, type Route } from "./state.ts";

type LayersRoute = Extract<Route, { page: "layers" }>;

const nodeLink = (id: string): Child => {
  const target = node(id);
  if (!target) return h("code", {}, id);
  return h("a.node-link", { href: "#", "data-kind": target.kind, onclick: (event) => (event.preventDefault(), go(routeTo(id))) }, icon(target.icon ?? KIND_ICONS[target.kind]), target.name);
};

/** The layers page: its element, and `show` to bring a route onto it. */
export type LayersPage = { element: HTMLElement; show(route: LayersRoute): Promise<void> };

/** Make the layers page. */
export const createLayersPage = (): LayersPage => {
  const canvas = createCanvas();
  let all = false;
  let svg: SVGSVGElement | null = null;
  const toggle = h("button", { title: "Show every link that points outward", onclick: () => {
    all = !all;
    toggle.classList.toggle("on", all);
    svg?.classList.toggle("show-outward", all);
  } }, "Outward links");
  const count = outwardLinks(app.blueprint).length;
  const legend = h("div.map-legend", {},
    h("div", {}, h("strong.outward-note", {}, "↗ n outward"), ": links from a part, or anything inside it, to a part in an outer ring."),
    h("div.muted", {}, count
      ? `${count} link${count === 1 ? "" : "s"} in all. Dependencies should point inward; links into a cross-cutting ring are not counted.`
      : "Every link points inward or stays in its ring."),
  );
  const element = h("section.map-page", {}, canvas.element, legend, h("div.map-tools", {}, h("div.segmented", {}, toggle)));
  let loaded = false;

  const light = (id: string | null): void => {
    for (const item of svg?.querySelectorAll(".on") ?? []) item.classList.remove("on");
    if (!id || !svg) return;
    for (const link of svg.querySelectorAll<SVGGElement>("g.link.outward")) {
      const [from, to] = (link.dataset["id"] ?? "").split("->");
      if (from === id || to === id) link.classList.add("on");
    }
  };
  canvas.layer.addEventListener("pointerover", (event) => {
    const target = (event.target as Element).closest("g.node") as SVGGElement | null;
    light(target?.dataset["id"] ?? (app.route.page === "layers" ? app.route.select ?? null : null));
  });
  canvas.element.addEventListener("click", (event) => {
    if (canvas.dragged()) return;
    const target = (event.target as Element).closest("g.node") as SVGGElement | null;
    const select = target?.dataset["id"];
    go({ page: "layers", ...(select ? { select } : {}) }, true);
  });

  return {
    element,
    async show(route) {
      if (!loaded) {
        loaded = true;
        const response = await fetch(`views/${LAYERS_VIEW}.svg`);
        canvas.layer.innerHTML = response.ok ? await response.text() : "";
        svg = canvas.layer.querySelector("svg");
        if (svg) canvas.setSize(Number(svg.getAttribute("width")), Number(svg.getAttribute("height")));
        svg?.classList.toggle("show-outward", all);
        await canvas.fit(undefined, 0, 0.6);
      }
      for (const item of canvas.layer.querySelectorAll(".sel")) item.classList.remove("sel");
      if (route.select) canvas.layer.querySelector(`g.node[data-id="${CSS.escape(route.select)}"]`)?.classList.add("sel");
      light(route.select ?? null);
    },
  };
};

/** The side panel of the layers page: the rings from the core out, and the links that point outward. */
export const layersPanel = (): HTMLElement => {
  const blueprint = app.blueprint;
  const members = layerMembers(blueprint);
  const shown = new Set(Object.values(members).flat().map((item) => item.id));
  const outward = outwardLinks(blueprint);
  return h("div.insp", {},
    h("div.insp-head", {},
      h("div.kind-line", {}, h("span.kind", {}, "Layers")),
      h("h2", {}, "From the core outward"),
      h("p.summary", {}, "Each ring may depend on the rings inside it. A link from an inner ring to an outer one points outward; hover a part to see its own."),
    ),
    h("section.insp-section", {}, h("h3", {}, "Rings"),
      h("ol.rings", {}, Object.values(blueprint.layers).map((layer) =>
        h("li", {},
          h("strong", {}, layer.title),
          layer.summary ? h("p.muted", {}, layer.summary) : null,
          h("ul.chips", {}, members[layer.id]!.map((item) => h("li", {}, nodeLink(item.id), item.side ? h("span.kind-tag", {}, item.side) : null))),
        )))),
    h("section.insp-section", {}, h("h3", {}, `Pointing outward · ${outward.length}`),
      outward.length
        ? h("ul.links", {}, outward.map((link) =>
            h("li.link-row", {}, h("div", {},
              h("div", {}, nodeLink(layerMemberOf(blueprint, link.from, shown) ?? link.from), h("span.arrow", {}, icon("arrow-right")), nodeLink(layerMemberOf(blueprint, link.to, shown) ?? link.to)),
              h("div.link-meta", {}, link.label ?? link.kind, link.via ? h("span.via", {}, link.via) : null,
                h("span.muted", {}, `${node(link.from)?.name ?? link.from} → ${node(link.to)?.name ?? link.to}`))))))
        : h("p.muted", {}, "None: every dependency points inward.")),
  );
};
