/**
 * @file Rendering every view of a blueprint as SVG (each map level, each data view, each flow as
 * written, each state machine): light and dark with the board's header, and a bare light one for the explorer to
 * frame itself. Views render one after another, map levels first in \`mapViews\` order, then flows
 * and machines in model order, so the result is deterministic. Node-only.
 */
import { lucideIcon } from "./icons.ts";
import { dataViews, layoutData, renderDataSvg } from "./data.ts";
import { flowViewId, layoutFlow, renderFlowSvg } from "./flow.ts";
import { layoutLayers, renderLayersSvg } from "./layers.ts";
import { layoutMap } from "./layout.ts";
import { layoutMachine, renderMachineSvg } from "./machine.ts";
import { mapScene, mapViews } from "./scene.ts";
import { renderMapSvg } from "./svg.ts";
import type { Blueprint } from "./types.ts";

/** One map level as the three SVG documents a build writes. */
export type RenderedView = {
  id: string;
  light: string;
  dark: string;
  bare: string;
};

/**
 * Render every view of a blueprint: its map levels, its flows as written and its state machines.
 *
 * @param blueprint The merged model.
 * @returns Each view's id and its light, dark and bare SVG documents.
 */
export const renderViews = async (blueprint: Blueprint): Promise<RenderedView[]> => {
  const views: RenderedView[] = [];
  for (const id of mapViews(blueprint)) {
    const focus = id === "map" ? undefined : id.slice("map.".length);
    const scene = mapScene(blueprint, focus);
    if (!scene) continue;
    const layout = await layoutMap(scene);
    views.push({
      id,
      light: renderMapSvg(layout, { theme: "light", icon: lucideIcon }),
      dark: renderMapSvg(layout, { theme: "dark", icon: lucideIcon }),
      bare: renderMapSvg(layout, { theme: "light", icon: lucideIcon, bare: true }),
    });
  }
  const layers = layoutLayers(blueprint);
  if (layers) {
    views.push({
      id: layers.id,
      light: renderLayersSvg(layers, { theme: "light", icon: lucideIcon }),
      dark: renderLayersSvg(layers, { theme: "dark", icon: lucideIcon }),
      bare: renderLayersSvg(layers, { theme: "light", icon: lucideIcon, bare: true }),
    });
  }
  for (const id of dataViews(blueprint)) {
    const layout = await layoutData(blueprint, id === "data" ? undefined : id.slice("data.".length));
    if (!layout) continue;
    views.push({
      id,
      light: renderDataSvg(layout, { theme: "light", icon: lucideIcon }),
      dark: renderDataSvg(layout, { theme: "dark", icon: lucideIcon }),
      bare: renderDataSvg(layout, { theme: "light", icon: lucideIcon, bare: true }),
    });
  }
  for (const id of Object.keys(blueprint.flows)) {
    const layout = layoutFlow(blueprint, id);
    if (!layout) continue;
    views.push({
      id: flowViewId(id),
      light: renderFlowSvg(layout, { theme: "light", icon: lucideIcon }),
      dark: renderFlowSvg(layout, { theme: "dark", icon: lucideIcon }),
      bare: renderFlowSvg(layout, { theme: "light", icon: lucideIcon, bare: true }),
    });
  }
  for (const id of Object.keys(blueprint.machines)) {
    const layout = await layoutMachine(blueprint, id);
    if (!layout) continue;
    const owner = blueprint.nodes[layout.machine.of ?? ""]?.name;
    views.push({
      id: layout.id,
      light: renderMachineSvg(layout, { theme: "light", icon: lucideIcon }, owner),
      dark: renderMachineSvg(layout, { theme: "dark", icon: lucideIcon }, owner),
      bare: renderMachineSvg(layout, { theme: "light", icon: lucideIcon, bare: true }, owner),
    });
  }
  return views;
};
