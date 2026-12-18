/**
 * @file Building a blueprint: load and check it, then when there is no error write
 * `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, and every map level's SVGs under
 * `blueprints/site/svg/` and `blueprints/site/views/`, and the explorer beside them. Node-only.
 */
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blueprintsDir, loadBlueprint } from "./load.ts";
import { modelMarkdown } from "./markdown.ts";
import type { Finding } from "./types.ts";
import { writeExplorer } from "./site.ts";
import { renderViews } from "./views.ts";

const removeStale = (dir: string, produced: ReadonlySet<string>): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".svg") || produced.has(entry.name)) continue;
    unlinkSync(join(dir, entry.name));
  }
};

/**
 * Load a project's blueprint, refuse to write anything when there is no blueprint or any error,
 * and otherwise write `blueprints/site/blueprint.json`, `blueprints/MODEL.md`, the views' light
 * and dark SVGs under `blueprints/site/svg/` and bare SVGs under `blueprints/site/views/`, removing
 * stale SVG files those folders no longer produce.
 *
 * @param projectDir The project folder.
 * @returns Whether the build wrote, its findings, the project-relative paths written and the counts.
 */
export const buildBlueprint = async (
  projectDir: string,
): Promise<{ ok: boolean; findings: Finding[]; written: string[]; counts?: Record<string, number> }> => {
  const loaded = await loadBlueprint(projectDir);
  if (!loaded.blueprint || loaded.findings.some((finding) => finding.severity === "error")) {
    return { ok: false, findings: loaded.findings, written: [] };
  }
  const blueprint = loaded.blueprint;
  const views = await renderViews(blueprint);
  const dir = blueprintsDir(projectDir);
  const siteDir = join(dir, "site");
  const svgDir = join(siteDir, "svg");
  const viewsDir = join(siteDir, "views");
  const sitePath = join(siteDir, "blueprint.json");
  const markdownPath = join(dir, "MODEL.md");
  mkdirSync(svgDir, { recursive: true });
  mkdirSync(viewsDir, { recursive: true });
  writeFileSync(sitePath, `${JSON.stringify(blueprint, null, 2)}\n`);
  writeFileSync(markdownPath, modelMarkdown(blueprint));
  const written = ["blueprints/site/blueprint.json", "blueprints/MODEL.md"];
  const producedSvgs = new Set<string>();
  const producedViews = new Set<string>();
  for (const view of views) {
    writeFileSync(join(svgDir, `${view.id}.light.svg`), view.light);
    writeFileSync(join(svgDir, `${view.id}.dark.svg`), view.dark);
    writeFileSync(join(viewsDir, `${view.id}.svg`), view.bare);
    producedSvgs.add(`${view.id}.light.svg`);
    producedSvgs.add(`${view.id}.dark.svg`);
    producedViews.add(`${view.id}.svg`);
    written.push(
      `blueprints/site/svg/${view.id}.light.svg`,
      `blueprints/site/svg/${view.id}.dark.svg`,
      `blueprints/site/views/${view.id}.svg`,
    );
  }
  removeStale(svgDir, producedSvgs);
  removeStale(viewsDir, producedViews);
  for (const file of await writeExplorer(siteDir, blueprint)) written.push(`blueprints/site/${file}`);
  return {
    ok: true,
    findings: loaded.findings,
    written,
    counts: {
      nodes: Object.keys(blueprint.nodes).length,
      links: blueprint.links.length,
      flows: Object.keys(blueprint.flows).length,
      machines: Object.keys(blueprint.machines).length,
      decisions: Object.keys(blueprint.decisions).length,
      milestones: Object.keys(blueprint.milestones).length,
      tours: Object.keys(blueprint.tours).length,
      views: views.length,
    },
  };
};
