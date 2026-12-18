/**
 * @file `light blueprint`: build the project's blueprint and print its summary and findings. Later
 * it will also serve the explorer.
 */
import { defineCommand } from "@lightstart/cli";
import { buildBlueprint, projectRoot } from "../../index.ts";
import type { Finding } from "../../index.ts";

const formatFinding = (finding: Finding): string => {
  const where = finding.at ?? "-";
  const id = finding.id !== undefined ? ` ${finding.id}` : "";
  return `${finding.severity} ${finding.rule} ${where}${id}: ${finding.message}`;
};

export default defineCommand({
  description: "Build the project's blueprint and print its summary",
  usage: "light blueprint",
  async run(ctx) {
    const projectDir = projectRoot(ctx.projectDir);
    const result = await buildBlueprint(projectDir);
    for (const finding of result.findings) ctx.log.log(formatFinding(finding));
    if (!result.ok) return 1;
    const counts = result.counts;
    if (counts) {
      ctx.log.log(
        `blueprint: ${Object.entries(counts).map(([name, n]) => `${n} ${n === 1 ? name.slice(0, -1) : name}`).join(", ")}`,
      );
    }
    for (const path of result.written) ctx.log.log(`wrote ${path}`);
    return 0;
  },
});
