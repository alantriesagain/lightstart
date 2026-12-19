/**
 * @file The explorer's entry: loads `blueprint.json` and `icons.json` beside the page, draws the
 * shell (the bar with the breadcrumb, search and theme; the sidebar with the pages and the
 * outline; the page; the inspector), and keeps it in step with the address and the keyboard.
 */
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { PALETTES } from "../svg.ts";
import type { Blueprint } from "../types.ts";
import { h, replace } from "./dom.ts";
import { icon } from "./icons.ts";
import { inspector } from "./inspector.ts";
import { createBoardPage, createFlowPage, dataList, flowPanel, flowsList, lifecyclePanel, lifecyclesList } from "./flows.ts";
import { createLayersPage, layersPanel } from "./layers.ts";
import { createMapPage, up } from "./map.ts";
import { openSearch, outline } from "./nav.ts";
import { decisionsPage, overviewPage, roadmapPage } from "./pages.ts";
import { app, go, node, parseHash, pathOf, setRoute, subscribe, type Route } from "./state.ts";
import { tourCard, tourTarget, type PageRoute } from "./tours.ts";

const THEME_KEY = "blueprint-theme";

const applyTheme = (): void => {
  document.documentElement.dataset["theme"] = app.theme;
};

const crumbs = (route: PageRoute): HTMLElement => {
  const items: Array<[string, Route]> = [["Overview", { page: "overview" }]];
  if (route.page === "map") {
    items.push(["Map", { page: "map" }]);
    for (const step of route.focus ? pathOf(route.focus) : []) items.push([step.name, { page: "map", focus: step.id }]);
  } else if (route.page === "layers") {
    items.push(["Layers", { page: "layers" }]);
  } else if (route.page === "flows" || route.page === "lifecycles" || route.page === "data") {
    items.push([route.page === "flows" ? "Flows" : route.page === "data" ? "Data" : "Lifecycles", { page: route.page }]);
    const title = route.id
      ? route.page === "flows" ? app.blueprint.flows[route.id]?.title : route.page === "data" ? node(route.id)?.name : app.blueprint.machines[route.id]?.title
      : undefined;
    if (route.id && title) items.push([title, { page: route.page, id: route.id }]);
  } else if (route.page !== "overview") {
    items.push([route.page === "decisions" ? "Decisions" : "Roadmap", { page: route.page }]);
  }
  return h("nav.crumbs.top", { "aria-label": "Where you are" }, items.map(([label, target], index) => [
    index ? h("span.sep", {}, icon("chevron-right")) : null,
    index === items.length - 1
      ? h("span.here", { "aria-current": "page" }, label)
      : h("a", { href: "#", onclick: (event) => (event.preventDefault(), go(target)) }, label),
  ]));
};

const boot = async (): Promise<void> => {
  const [blueprint, icons] = await Promise.all([
    fetch("blueprint.json").then((response) => response.json() as Promise<Blueprint>),
    fetch("icons.json").then((response) => (response.ok ? (response.json() as Promise<Record<string, string>>) : {})),
  ]);
  app.blueprint = blueprint;
  app.icons = icons;
  const stored = localStorage.getItem(THEME_KEY);
  app.theme = stored === "dark" || stored === "light" ? stored : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  applyTheme();
  document.title = `${blueprint.title} · blueprint`;
  document.head.appendChild(h("style", {}, `:root[data-theme="light"] svg.bp{${PALETTES.light}} :root[data-theme="dark"] svg.bp{${PALETTES.dark}}`));

  const map = createMapPage();
  const flowPage = createFlowPage();
  const layersPage = createLayersPage();
  const hasLayers = Object.keys(app.blueprint.layers ?? {}).length > 0;
  const lifecyclePage = createBoardPage((route) => (route.page === "lifecycles" && route.id ? `machine.${route.id}` : undefined));
  const dataPage = createBoardPage((route) => (route.page === "data" && route.id ? `data.${route.id}` : undefined));
  const hasData = Object.values(app.blueprint.nodes).some((item) => item.kind === "entity");
  const bar = h("header.bar", {});
  const sidebar = h("aside.sidebar", {});
  const main = h("main.main", {});
  const panel = h("aside.inspector", { "aria-label": "Inspector" });
  document.body.replaceChildren(h("div.shell", {}, bar, sidebar, main, panel));

  const pageLink = (label: string, glyph: string, target: Route, active: boolean): HTMLElement =>
    h("a.page-link", { href: "#", class: active ? "active" : "", onclick: (event) => (event.preventDefault(), go(target)) }, icon(glyph), label);

  const drawSidebar = (): void => {
    const route = app.route;
    replace(sidebar,
      h("nav.pages", {},
        pageLink("Overview", "house", { page: "overview" }, route.page === "overview"),
        pageLink("Map", "map", { page: "map" }, route.page === "map"),
        hasLayers ? pageLink("Layers", "target", { page: "layers" }, route.page === "layers") : null,
        Object.keys(app.blueprint.flows).length ? pageLink("Flows", "workflow", { page: "flows" }, route.page === "flows") : null,
        Object.keys(app.blueprint.machines).length ? pageLink("Lifecycles", "refresh-cw", { page: "lifecycles" }, route.page === "lifecycles") : null,
        hasData ? pageLink("Data", "database", { page: "data" }, route.page === "data") : null,
        Object.keys(app.blueprint.decisions).length ? pageLink("Decisions", "scale", { page: "decisions" }, route.page === "decisions") : null,
        Object.keys(app.blueprint.milestones).length ? pageLink("Roadmap", "flag", { page: "roadmap" }, route.page === "roadmap") : null,
      ),
      h("div.sidebar-title", {}, "Outline"),
      outline(route),
    );
    sidebar.querySelector(".row.selected, .row.focus")?.scrollIntoView({ block: "nearest" });
  };
  document.addEventListener("outline-toggle", drawSidebar);

  const draw = async (): Promise<void> => {
    const route = app.route.page === "tour" ? tourTarget(app.blueprint.tours[app.route.id]?.steps[app.route.step - 1]) : app.route;
    const card = app.route.page === "tour" ? tourCard(app.route) : null;
    document.querySelector(".tour-card")?.remove();
    document.body.classList.toggle("touring", !!card);
    if (card) document.querySelector(".shell")?.appendChild(card);
    replace(bar,
      h("a.brand", { href: "#", onclick: (event) => (event.preventDefault(), go({ page: "overview" })) }, app.blueprint.title),
      crumbs(route),
      h("div.bar-actions", {},
        h("button.search-button", { onclick: openSearch, title: "Search (/ or ⌘K)" }, icon("search"), h("span", {}, "Search"), h("kbd", {}, "/")),
        h("button.icon-button", {
          title: app.theme === "dark" ? "Light theme" : "Dark theme",
          onclick: () => {
            app.theme = app.theme === "dark" ? "light" : "dark";
            localStorage.setItem(THEME_KEY, app.theme);
            applyTheme();
            void draw();
          },
        }, icon(app.theme === "dark" ? "sun" : "moon")),
      ),
    );
    drawSidebar();
    const panelContent =
      route.page === "flows" && route.id && !route.select ? flowPanel(route)
      : route.page === "lifecycles" && route.id && !route.select ? lifecyclePanel(route)
      : route.page === "layers" && !route.select ? layersPanel()
      : inspector(route);
    panel.hidden = !panelContent;
    const closePanel = (): void => {
      if (route.page === "map") go({ page: "map", ...(route.focus ? { focus: route.focus } : {}) }, true);
      else if (route.page === "flows" && route.select) go({ page: "flows", ...(route.id ? { id: route.id } : {}), ...(route.depth ? { depth: route.depth } : {}) }, true);
      else if (route.page === "layers" && route.select) go({ page: "layers" }, true);
      else if ((route.page === "lifecycles" || route.page === "data") && route.select) go({ page: route.page, ...(route.id ? { id: route.id } : {}) }, true);
      else panel.hidden = true;
    };
    replace(panel, panelContent ? [h("button.icon-button.close", { title: "Close", onclick: closePanel }, icon("x")), panelContent] : null);
    document.body.dataset["page"] = ((route.page === "flows" || route.page === "lifecycles" || route.page === "data") && route.id) || route.page === "layers" ? "map" : route.page;
    if (route.page === "layers") {
      if (main.firstChild !== layersPage.element) replace(main, layersPage.element);
      await layersPage.show(route);
    } else if (route.page === "map") {
      if (main.firstChild !== map.element) replace(main, map.element);
      await map.show(route);
    } else if (route.page === "flows" && route.id) {
      if (main.firstChild !== flowPage.element) replace(main, flowPage.element);
      await flowPage.show(route);
    } else if (route.page === "lifecycles" && route.id) {
      if (main.firstChild !== lifecyclePage.element) replace(main, lifecyclePage.element);
      await lifecyclePage.show(route);
    } else if (route.page === "data" && route.id) {
      if (main.firstChild !== dataPage.element) replace(main, dataPage.element);
      await dataPage.show(route);
    } else if (route.page === "flows" || route.page === "lifecycles" || route.page === "data") {
      replace(main, route.page === "flows" ? flowsList() : route.page === "data" ? dataList() : lifecyclesList());
      main.scrollTop = 0;
    } else {
      replace(main, route.page === "overview" ? overviewPage() : route.page === "decisions" ? decisionsPage(route.select) : roadmapPage(route.select));
      main.scrollTop = 0;
      if ("select" in route && route.select) document.getElementById(`${route.page === "decisions" ? "d" : "m"}-${route.select}`)?.scrollIntoView({ block: "start" });
    }
  };

  subscribe(() => void draw());
  addEventListener("popstate", () => setRoute(parseHash(location.hash)));
  addEventListener("hashchange", () => setRoute(parseHash(location.hash)));
  addEventListener("keydown", (event) => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (typing) return;
    if (app.route.page === "tour") {
      const tour = app.blueprint.tours[app.route.id];
      if (event.key === "ArrowRight" && tour && app.route.step < tour.steps.length) go({ page: "tour", id: app.route.id, step: app.route.step + 1 });
      else if (event.key === "ArrowLeft" && app.route.step > 1) go({ page: "tour", id: app.route.id, step: app.route.step - 1 });
      else if (event.key === "Escape") go({ page: "overview" });
      return;
    }
    if (event.key === "/" || (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey))) {
      event.preventDefault();
      openSearch();
    } else if (event.key === "Escape" && app.route.page === "map") {
      up(app.route);
    } else if (event.key === "Enter" && app.route.page === "map" && app.route.select && (node(app.route.select)?.children.length ?? 0) > 0) {
      go({ page: "map", focus: app.route.select });
    }
  });
  setRoute(parseHash(location.hash));
};

boot().catch((error: unknown) => {
  document.body.replaceChildren(h("p.boot-error", {}, `The blueprint could not be loaded: ${String(error)}`));
});
