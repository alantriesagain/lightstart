/**
 * @file `light blueprint:readme [view] [--file README.md] [--url <explorer>]`: build, then write the
 * view's light and dark boards as a `<picture>` into the README between its markers, linked to the
 * published explorer (`--url`, else the blueprint's `site.url`).
 */
import { defineCommand } from "@lightstart/cli";
import { buildBlueprint } from "../../../build.ts";
import { loadBlueprint, projectRoot } from "../../../load.ts";
import { writeReadme } from "../../../readme.ts";
import { mapViews } from "../../../scene.ts";

export default defineCommand({
  description: "Put a blueprint view's picture in the project's README",
  usage: "light blueprint:readme [view] [--file README.md] [--url <explorer url>]",
  args: {
    view: { positional: true, description: "The view to show (default: map, the top level)" },
    file: { default: "README.md", description: "The README, relative to the project" },
    url: { description: "Where the explorer is published (default: the blueprint's site.url)" },
  },
  async run(ctx, { view, file, url }) {
    const projectDir = projectRoot(ctx.projectDir);
    const built = await buildBlueprint(projectDir);
    if (!built.ok) {
      for (const finding of built.findings.filter((item) => item.severity === "error")) ctx.log.error(`${finding.rule} ${finding.at ?? "-"}: ${finding.message}`);
      return 1;
    }
    const loaded = await loadBlueprint(projectDir);
    const blueprint = loaded.blueprint!;
    const id = typeof view === "string" && view ? view : "map";
    const known = [...mapViews(blueprint), ...built.written.filter((path) => path.startsWith("blueprints/site/views/")).map((path) => path.slice("blueprints/site/views/".length, -".svg".length))];
    if (!known.includes(id)) {
      ctx.log.error(`no view ${id}; views: ${[...new Set(known)].join(", ")}`);
      return 1;
    }
    const site = typeof url === "string" && url ? url : blueprint.site?.url;
    const result = writeReadme(projectDir, { file, view: id, title: `${blueprint.title}: ${id === "map" ? "the map" : id}`, ...(site ? { url: site } : {}) });
    ctx.log.log(`${result.file}: ${result.changed ? "updated" : "unchanged"}${site ? "" : " (no site.url: the picture links nowhere)"}`);
    return 0;
  },
});
