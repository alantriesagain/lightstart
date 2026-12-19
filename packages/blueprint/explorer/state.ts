/**
 * @file The explorer's state: the loaded model, the route kept in the address's hash (so a static
 * host under any base serves every view), the lens, the theme, and one change signal the shell
 * listens to.
 */
import type { Blueprint, BlueprintNode, Status } from "../types.ts";

/**
 * Where the explorer is. \`select\` names a node, \`edge\` a drawn edge (\`from->to\`), \`flow\` a
 * flow lit on the map, \`depth\` the level a flow is drawn at.
 */
export type Route =
  | { page: "overview" }
  | { page: "map"; focus?: string; select?: string; edge?: string; flow?: string; lit?: string[] }
  | { page: "flows"; id?: string; depth?: number; select?: string }
  | { page: "lifecycles"; id?: string; select?: string }
  | { page: "data"; id?: string; select?: string }
  | { page: "tour"; id: string; step: number }
  | { page: "layers"; select?: string }
  | { page: "decisions"; select?: string }
  | { page: "roadmap"; select?: string };

/** Which work the map shows at full strength: everything, what runs today, or what is planned. */
export type Lens = "all" | "now" | "next";

/** The explorer's state. */
export const app: {
  blueprint: Blueprint;
  icons: Record<string, string>;
  route: Route;
  previous: Route | null;
  lens: Lens;
  theme: "light" | "dark";
} = {
  blueprint: { v: 1, title: "", roots: [], nodes: {}, links: [], flows: {}, machines: {}, zones: {}, layers: {}, decisions: {}, milestones: {}, tours: {} },
  icons: {},
  route: { page: "overview" },
  previous: null,
  lens: "all",
  theme: "light",
};

const listeners = new Set<() => void>();

/** Call `listener` after every change of route, lens or theme. */
export const subscribe = (listener: () => void): void => {
  listeners.add(listener);
};

/** Tell the listeners the state changed. */
export const changed = (): void => {
  for (const listener of listeners) listener();
};

/** The route an address hash names. */
export const parseHash = (hash: string): Route => {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const select = params.get("n") ?? undefined;
  const edge = params.get("e") ?? undefined;
  const flow = params.get("f") ?? undefined;
  const depth = Number(params.get("d"));
  if (parts[0] === "map") {
    return { page: "map", ...(parts[1] ? { focus: parts[1] } : {}), ...(select ? { select } : {}), ...(edge ? { edge } : {}), ...(flow ? { flow } : {}) };
  }
  if (parts[0] === "flows") {
    return { page: "flows", ...(parts[1] ? { id: parts[1] } : {}), ...(Number.isInteger(depth) && depth > 0 ? { depth } : {}), ...(select ? { select } : {}) };
  }
  if (parts[0] === "layers") return { page: "layers", ...(select ? { select } : {}) };
  if (parts[0] === "tour" && parts[1]) return { page: "tour", id: parts[1], step: Math.max(1, Number(parts[2]) || 1) };
  if (parts[0] === "lifecycles" || parts[0] === "data") return { page: parts[0], ...(parts[1] ? { id: parts[1] } : {}), ...(select ? { select } : {}) };
  if (parts[0] === "decisions") return { page: "decisions", ...(select ? { select } : {}) };
  if (parts[0] === "roadmap") return { page: "roadmap", ...(select ? { select } : {}) };
  return { page: "overview" };
};

/** The hash that names a route. */
export const formatHash = (route: Route): string => {
  const query = new URLSearchParams();
  if (route.page !== "tour" && "select" in route && route.select) query.set("n", route.select);
  if (route.page === "map" && route.edge) query.set("e", route.edge);
  if (route.page === "map" && route.flow) query.set("f", route.flow);
  if (route.page === "flows" && route.depth) query.set("d", String(route.depth));
  const tail = query.size ? `?${query.toString()}` : "";
  if (route.page === "map") return `#/map${route.focus ? `/${encodeURIComponent(route.focus)}` : ""}${tail}`;
  if ((route.page === "flows" || route.page === "lifecycles" || route.page === "data") && route.id) return `#/${route.page}/${encodeURIComponent(route.id)}${tail}`;
  if (route.page === "overview") return "#/";
  if (route.page === "tour") return `#/tour/${encodeURIComponent(route.id)}/${route.step}`;
  return `#/${route.page}${tail}`;
};

/** Go to a route; `replace` keeps the browser's history entry (a selection, not a move). */
export const go = (route: Route, replace = false): void => {
  const hash = formatHash(route);
  if (hash === location.hash) return;
  if (replace) history.replaceState(null, "", hash);
  else history.pushState(null, "", hash);
  setRoute(parseHash(hash));
};

/** Take a route from the address, remembering the one before it for transitions. */
export const setRoute = (route: Route): void => {
  app.previous = app.route;
  app.route = route;
  changed();
};

/** A node by id. */
export const node = (id: string | undefined): BlueprintNode | undefined => (id === undefined ? undefined : app.blueprint.nodes[id]);

/** The nodes from the root down to `id`, inclusive. */
export const pathOf = (id: string): BlueprintNode[] => {
  const chain: BlueprintNode[] = [];
  for (let at = node(id); at; at = node(at.parent)) chain.unshift(at);
  return chain;
};

/** Every node below `id`. */
export const descendants = (id: string): number => (node(id)?.children ?? []).reduce((sum, child) => sum + 1 + descendants(child), 0);

/** The map route that shows `id` as a card, selected. */
export const routeTo = (id: string): Extract<Route, { page: "map" }> => {
  const parent = node(id)?.parent;
  return { page: "map", ...(parent ? { focus: parent } : {}), select: id };
};

/** The statuses the map marks as planned. */
export const PLANNED: ReadonlySet<Status> = new Set<Status>(["next", "decided", "later"]);

/** How a status is written. */
export const STATUS_LABEL: Record<Status, string> = {
  built: "Built",
  building: "Building",
  next: "Next",
  decided: "Decided",
  later: "Later",
  retired: "Retired",
};
