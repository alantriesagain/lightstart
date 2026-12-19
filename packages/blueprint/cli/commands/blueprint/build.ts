/**
 * @file `light blueprint:build`: load and check the blueprint, write `blueprints/site/blueprint.json`
 * and `blueprints/MODEL.md`, and report the findings, written paths and counts.
 */
import { defineCommand } from "@lightstart/cli";
import { writeGuide, writeSkill } from "../../../guide.ts";
import { buildBlueprint, projectRoot } from "../../../index.ts";
import type { Finding } from "../../../index.ts";

const formatFinding = (finding: Finding): string => {
  const where = finding.at ?? "-";
  const id = finding.id !== undefined ? ` ${finding.id}` : "";
  return `${finding.severity} ${finding.rule} ${where}${id}: ${finding.message}`;
};

export default defineCommand({
  description: "Build the project's blueprint into blueprint.json and MODEL.md",
  usage: "light blueprint:build",
  async run(ctx) {
    const projectDir = projectRoot(ctx.projectDir);
    for (const [path, status] of [["blueprints/AGENTS.md", writeGuide(projectDir)], [".claude/skills/software-blueprint/SKILL.md", writeSkill(projectDir)]] as const) {
      if (status === "created" || status === "updated") ctx.log.log(`${path}: ${status}`);
    }
    const result = await buildBlueprint(projectDir);
    for (const finding of result.findings) ctx.log.log(formatFinding(finding));
    if (!result.ok) return 1;
    for (const path of result.written) ctx.log.log(`wrote ${path}`);
    const counts = result.counts;
    if (counts) {
      ctx.log.log(
        `${Object.entries(counts).map(([name, n]) => `${n} ${n === 1 ? name.slice(0, -1) : name}`).join(", ")}`,
      );
    }
    return 0;
  },
});
