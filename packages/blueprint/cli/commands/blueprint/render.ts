/**
 * @file `light blueprint:render [view...] [--theme light|dark]`: build the blueprint, then render
 * each built view's SVG to `blueprints/renders/<id>.png` through Playwright.
 */
import { relative } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { buildBlueprint, loadBlueprint, planRenders, projectRoot, renderPlan } from "../../../index.ts";
import type { Finding } from "../../../index.ts";

const formatFinding = (finding: Finding): string => {
  const where = finding.at ?? "-";
  const id = finding.id !== undefined ? ` ${finding.id}` : "";
  return `${finding.severity} ${finding.rule} ${where}${id}: ${finding.message}`;
};

export default defineCommand({
  description: "Build the project's blueprint and render its views to PNG",
  usage: "light blueprint:render [view...] [--theme light|dark]",
  args: {
    views: { positional: true, rest: true, description: "View ids to render (default: every view)" },
    theme: { choices: ["light", "dark"], default: "light", description: "Theme to render" },
  },
  async run(ctx, { views, theme }) {
    const projectDir = projectRoot(ctx.projectDir);
    const built = await buildBlueprint(projectDir);
    for (const finding of built.findings) ctx.log.log(formatFinding(finding));
    if (!built.ok) return 1;
    const loaded = await loadBlueprint(projectDir);
    if (!loaded.blueprint) return 1;
    const valid = built.written
      .filter((path) => path.startsWith("blueprints/site/views/") && path.endsWith(".svg"))
      .map((path) => path.slice("blueprints/site/views/".length, -".svg".length));
    const only = views.filter((view) => typeof view === "string");
    const unknown = only.filter((view) => !valid.includes(view));
    if (unknown.length > 0) {
      ctx.log.error(`unknown view${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}; valid views: ${valid.join(", ")}`);
      return 1;
    }
    try {
      const plan = planRenders(projectDir, valid, only, theme);
      const rendered = await renderPlan(plan, projectDir);
      for (const target of rendered) ctx.log.log(relative(projectDir, target.path));
      return 0;
    } catch (error) {
      ctx.log.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  },
});
