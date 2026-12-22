/**
 * @file `light design:build [canvas]`: run one canvas's `build.mjs`, or every canvas's, and write
 * the local previews.
 */
import { existsSync } from "node:fs";
import { defineCommand } from "@lightstart/cli";
import { buildCanvas, canvasDir, canvasNames, projectRoot } from "../../../canvas.ts";
import { writeDesignGuide, writeDesignSkill } from "../../../guide.ts";

export default defineCommand({
  description: "Build one design canvas, or every canvas under design/",
  usage: "light design:build [canvas]",
  args: {
    canvas: { positional: true, description: "Canvas under design/ (default: every canvas)" },
  },
  run(ctx, { canvas }) {
    const projectDir = projectRoot(ctx.projectDir);
    const guide = writeDesignGuide(projectDir);
    if (guide === "created" || guide === "updated") ctx.log.log(`design/AGENTS.md: ${guide}`);
    const skill = writeDesignSkill(projectDir);
    if (skill === "created" || skill === "updated") ctx.log.log(`.claude/skills/design-canvas/SKILL.md: ${skill}`);
    const names = canvas ? [canvas] : canvasNames(projectDir);
    if (!names.length) {
      ctx.log.error("no canvases under design/ (a canvas is a folder with a build.mjs)");
      return 1;
    }
    let status = 0;
    for (const name of names) {
      const dir = canvasDir(projectDir, name);
      if (!existsSync(dir)) {
        ctx.log.error(`no canvas design/${name}`);
        status = 1;
        continue;
      }
      ctx.log.log(`design/${name}: building…`);
      const result = buildCanvas(dir);
      if (!result.ok) {
        ctx.log.error(`design/${name} did not build`);
        status = result.status;
        continue;
      }
      ctx.log.log(
        `design/${name}: ${result.boards} boards in ${((result.ms ?? 0) / 1000).toFixed(1)}s, preview at ${result.preview}`,
      );
    }
    return status;
  },
});
