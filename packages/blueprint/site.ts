/**
 * @file Writing the explorer into a built site: the page, its stylesheet, its script bundled by
 * esbuild from `explorer/`, and `icons.json`, the Lucide icons the model and the explorer draw.
 * The site then works from any static host, under any path. Node-only.
 */
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { UI_ICONS } from "./explorer/icons.ts";
import { lucideIcon } from "./icons.ts";
import { KIND_ICONS } from "./svg.ts";
import type { Blueprint } from "./types.ts";

const EXPLORER = fileURLToPath(new URL("./explorer/", import.meta.url));

/** The site's files the explorer writes, relative to the site folder. */
export const EXPLORER_FILES = ["index.html", "explorer.css", "explorer.js", "icons.json"] as const;

/**
 * The icons a blueprint's site needs: each kind's, each node's own, and the explorer's controls'.
 *
 * @param blueprint The merged model.
 * @returns Icon bodies by name; a name Lucide does not have is left out.
 */
export const siteIcons = (blueprint: Blueprint): Record<string, string> => {
  const names = new Set<string>([...Object.values(KIND_ICONS), ...UI_ICONS]);
  for (const node of Object.values(blueprint.nodes)) if (node.icon) names.add(node.icon);
  const icons: Record<string, string> = {};
  for (const name of [...names].sort()) {
    const body = lucideIcon(name);
    if (body) icons[name] = body;
  }
  return icons;
};

/**
 * Write the explorer into a site folder that already holds `blueprint.json` and the views.
 *
 * @param siteDir The site folder.
 * @param blueprint The merged model, for the icons it names.
 * @returns The files written, relative to the site folder.
 */
export const writeExplorer = async (siteDir: string, blueprint: Blueprint): Promise<string[]> => {
  const bundled = await build({
    entryPoints: [join(EXPLORER, "main.ts")],
    bundle: true,
    format: "esm",
    minify: true,
    target: "es2022",
    write: false,
    logLevel: "silent",
    legalComments: "none",
  });
  writeFileSync(join(siteDir, "explorer.js"), bundled.outputFiles[0]!.contents);
  copyFileSync(join(EXPLORER, "style.css"), join(siteDir, "explorer.css"));
  copyFileSync(join(EXPLORER, "index.html"), join(siteDir, "index.html"));
  writeFileSync(join(siteDir, "icons.json"), `${JSON.stringify(siteIcons(blueprint))}\n`);
  return [...EXPLORER_FILES];
};
