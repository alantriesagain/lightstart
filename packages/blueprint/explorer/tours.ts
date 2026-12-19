/**
 * @file Tours: a guided walk where each step shows a page (a map level with parts lit, a flow, a
 * lifecycle) and a card over it says what to look at, with Back and Next. The list of tours sits
 * on the overview.
 */
import type { TourStep } from "../types.ts";
import { h, markdown } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, go, node, routeTo, type Route } from "./state.ts";

type TourRoute = Extract<Route, { page: "tour" }>;

/** A route that draws a page, which every route but a tour's is. */
export type PageRoute = Exclude<Route, { page: "tour" }>;

/** The page a tour step shows. */
export const tourTarget = (step: TourStep | undefined): PageRoute => {
  if (!step) return { page: "overview" };
  if (step.flow && app.blueprint.flows[step.flow]) return { page: "flows", id: step.flow };
  if (step.machine && app.blueprint.machines[step.machine]) return { page: "lifecycles", id: step.machine };
  const lit = (step.highlight ?? []).filter((id) => node(id));
  const focus = node(step.focus);
  if (focus) {
    if (focus.children.length > 0) return { page: "map", focus: focus.id, ...(lit.length ? { lit } : {}) };
    return { ...routeTo(focus.id), ...(lit.length ? { lit } : {}) };
  }
  if (lit.length) {
    const parent = node(lit[0])?.parent;
    return { page: "map", ...(parent ? { focus: parent } : {}), lit };
  }
  return { page: "map" };
};

/** The card over a tour step's page. */
export const tourCard = (route: TourRoute): HTMLElement | null => {
  const tour = app.blueprint.tours[route.id];
  if (!tour) return null;
  const total = tour.steps.length;
  const index = Math.min(route.step, total) - 1;
  const step = tour.steps[index]!;
  const move = (to: number): void => go({ page: "tour", id: tour.id, step: to });
  return h("aside.tour-card", { "aria-label": `${tour.title}, step ${index + 1} of ${total}` },
    h("div.tour-top", {},
      h("span.tour-name", {}, tour.title),
      h("span.tour-count", {}, `${index + 1} / ${total}`),
      h("button.icon-button", { title: "End the tour", onclick: () => go({ page: "overview" }) }, icon("x")),
    ),
    h("div.tour-progress", {}, h("i", { style: `width:${((index + 1) / total) * 100}%` })),
    h("h3", {}, step.title),
    markdown(step.text),
    h("div.tour-actions", {},
      h("button.secondary", { disabled: index === 0, onclick: () => move(index) }, icon("arrow-left"), "Back"),
      index + 1 < total
        ? h("button.primary", { onclick: () => move(index + 2) }, "Next", icon("arrow-right"))
        : h("button.primary", { onclick: () => go({ page: "overview" }) }, "Finish"),
    ),
  );
};

/** The tours section of the overview, or null when the model has none. */
export const toursSection = (): HTMLElement | null => {
  const tours = Object.values(app.blueprint.tours);
  if (!tours.length) return null;
  return h("section.tours", {},
    h("h2", {}, "Tours"),
    h("div.cards", {}, tours.map((tour) =>
      h("button.card.tour", { onclick: () => go({ page: "tour", id: tour.id, step: 1 }) },
        h("span.kind-line", {}, icon("compass"), h("span.kind", {}, `${tour.steps.length} steps`)),
        h("strong", {}, tour.title),
        tour.summary ? h("span.summary", {}, tour.summary) : null,
      ))),
  );
};
