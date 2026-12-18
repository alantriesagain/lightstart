/**
 * @file Building a blueprint: load and check it, then write `blueprints/site/blueprint.json` and
 * `blueprints/MODEL.md` when there is no error. Node-only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { blueprintsDir, loadBlueprint } from "./load.ts";
import { modelMarkdown } from "./markdown.ts";
import type { Finding } from "./types.ts";

/**
 * Load a project's blueprint, refuse to write anything when there is no blueprint or any error,
 * and otherwise write `blueprints/site/blueprint.json` and `blueprints/MODEL.md`.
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
  const dir = blueprintsDir(projectDir);
  const sitePath = join(dir, "site", "blueprint.json");
  const markdownPath = join(dir, "MODEL.md");
  mkdirSync(dirname(sitePath), { recursive: true });
  writeFileSync(sitePath, `${JSON.stringify(blueprint, null, 2)}\n`);
  writeFileSync(markdownPath, modelMarkdown(blueprint));
  return {
    ok: true,
    findings: loaded.findings,
    written: ["blueprints/site/blueprint.json", "blueprints/MODEL.md"],
    counts: {
      nodes: Object.keys(blueprint.nodes).length,
      links: blueprint.links.length,
      flows: Object.keys(blueprint.flows).length,
      machines: Object.keys(blueprint.machines).length,
      decisions: Object.keys(blueprint.decisions).length,
      milestones: Object.keys(blueprint.milestones).length,
      tours: Object.keys(blueprint.tours).length,
    },
  };
};
