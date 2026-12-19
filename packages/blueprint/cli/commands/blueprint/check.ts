/**
 * @file `light blueprint:check [--json] [--rules a,b]`: load and check the blueprint without writing
 * anything; errors exit 1 and warnings only report.
 */
import { defineCommand } from "@lightstart/cli";
import { loadBlueprint, projectRoot, RULES } from "../../../index.ts";
import type { Finding } from "../../../index.ts";

const formatFinding = (finding: Finding): string => {
  const where = finding.at ?? "-";
  const id = finding.id !== undefined ? ` ${finding.id}` : "";
  return `${finding.severity} ${finding.rule} ${where}${id}: ${finding.message}`;
};

export default defineCommand({
  description: "Check the project's blueprint for model problems",
  usage: "light blueprint:check [--json] [--rules a,b]",
  args: {
    json: { flag: true, description: "Print the findings as a JSON array" },
    rules: { description: "Only report these rules, comma separated" },
  },
  async run(ctx, { json, rules }) {
    const projectDir = projectRoot(ctx.projectDir);
    let selected: Set<string> | null = null;
    if (rules !== undefined) {
      const asked = rules
        .split(",")
        .map((rule) => rule.trim())
        .filter((rule) => rule.length > 0);
      const unknown = asked.filter((rule) => !(rule in RULES));
      if (unknown.length > 0) {
        ctx.log.error(`unknown rule${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}; known rules: ${Object.keys(RULES).join(", ")}`);
        return 1;
      }
      selected = new Set(asked);
    }
    const loaded = await loadBlueprint(projectDir);
    const findings = loaded.findings.filter((finding) => selected === null || selected.has(finding.rule));
    const errors = findings.filter((finding) => finding.severity === "error").length;
    const warnings = findings.length - errors;
    if (json) {
      process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`);
    } else {
      for (const finding of findings) ctx.log.log(formatFinding(finding));
      ctx.log.log(`${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`);
    }
    return errors > 0 ? 1 : 0;
  },
});
