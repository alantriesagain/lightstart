// node-only
/**
 * @file The explorer's hash routes: every route shape round-trips through `formatHash` and
 * `parseHash`, and an unknown path answers the overview.
 */
import { done, eq } from "@lightstart/test/assert.ts";
import { formatHash, parseHash } from "../explorer/state.ts";
import type { Route } from "../explorer/state.ts";

const routes: Array<{ label: string; route: Route }> = [
  { label: "overview", route: { page: "overview" } },
  { label: "map", route: { page: "map" } },
  {
    label: "map with focus, selection, edge and flow",
    route: { page: "map", focus: "s", select: "a1", edge: "a->b", flow: "f" },
  },
  {
    label: "flows with id, depth and selection",
    route: { page: "flows", id: "placeOrder", depth: 2, select: "a1" },
  },
  { label: "lifecycles with selection", route: { page: "lifecycles", id: "order", select: "draft" } },
  { label: "data with selection", route: { page: "data", id: "g", select: "a" } },
  { label: "decisions with selection", route: { page: "decisions", select: "singleDatabase" } },
  { label: "roadmap with selection", route: { page: "roadmap", select: "m1" } },
  { label: "tour with id and step", route: { page: "tour", id: "bookshop", step: 3 } },
];

for (const { label, route } of routes) {
  eq(`${label} round-trips through its hash`, JSON.stringify(parseHash(formatHash(route))), JSON.stringify(route));
}

for (const hash of ["#/nope", "#/mapish/x", "#/tour", "#/unknown?n=a", ""]) {
  eq(`the unknown path ${JSON.stringify(hash)} answers the overview`, JSON.stringify(parseHash(hash)), JSON.stringify({ page: "overview" }));
}

done();
