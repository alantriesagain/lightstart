/**
 * @file Rendering every map level of a blueprint as SVG: light and dark with the board's header,
 * and a bare light one for the explorer to frame itself. Levels render one after another, in
 * `mapViews` order, so the result is deterministic. Node-only.
 */
import { lucideIcon } from "./icons.ts";
import { layoutMap } from "./layout.ts";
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
 * Render every map level of a blueprint.
 *
 * @param blueprint The merged model.
 * @returns Each level's id and its light, dark and bare SVG documents, in `mapViews` order.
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
  return views;
};
