/**
 * @file `light blueprint`: build the project's blueprint, print its summary and findings, then serve
 * the explorer and rebuild as `blueprints/` changes; `--build` stops after the build.
 */
import { defineCommand } from "@lightstart/cli";
import { writeGuide, writeSkill } from "../../guide.ts";
import { buildBlueprint, projectRoot, serveBlueprint, serveUntilSignal } from "../../index.ts";
import type { Finding } from "../../index.ts";

const formatFinding = (finding: Finding): string => {
  const where = finding.at ?? "-";
  const id = finding.id !== undefined ? ` ${finding.id}` : "";
  return `${finding.severity} ${finding.rule} ${where}${id}: ${finding.message}`;
};

const validPort = (value: string): number | null => {
  const port = Number(value);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : null;
};

export default defineCommand({
  description: "Build the project's blueprint and serve its explorer",
  usage: "light blueprint [--build] [--port <n>] [--host <h>]",
  args: {
    build: { flag: true, description: "Build only, do not serve" },
    port: { default: "5190", description: "Port for the explorer (the next free one when busy; 0 asks the system)" },
    host: { default: "127.0.0.1", description: "Host for the explorer" },
  },
  async run(ctx, { build, port, host }) {
    const projectDir = projectRoot(ctx.projectDir);
    for (const [path, status] of [["blueprints/AGENTS.md", writeGuide(projectDir)], [".claude/skills/software-blueprint/SKILL.md", writeSkill(projectDir)]] as const) {
      if (status === "created" || status === "updated") ctx.log.log(`${path}: ${status}`);
    }
    const result = await buildBlueprint(projectDir);
    for (const finding of result.findings) ctx.log.log(formatFinding(finding));
    if (!result.ok) return 1;
    const counts = result.counts;
    if (counts) {
      ctx.log.log(`blueprint: ${Object.entries(counts).map(([name, n]) => `${n} ${n === 1 ? name.slice(0, -1) : name}`).join(", ")}`);
    }
    if (build) return 0;
    const at = validPort(port);
    if (at === null) {
      ctx.log.error(`--port must be a number from 0 to 65535, not ${port}`);
      return 1;
    }
    const server = await serveBlueprint(projectDir, {
      port: at,
      host,
      onBuild: (rebuilt) => {
        for (const finding of rebuilt.findings.filter((item) => item.severity === "error")) ctx.log.error(formatFinding(finding));
        ctx.log.log(rebuilt.ok ? "rebuilt; reloading the explorer" : "the build has errors; the explorer keeps the last good build");
      },
    });
    ctx.log.log(`explorer at ${server.url} (Ctrl+C stops it)`);
    await serveUntilSignal(server);
    return 0;
  },
});
