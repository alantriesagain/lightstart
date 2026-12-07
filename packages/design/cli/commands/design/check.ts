/**
 * @file `light design:check <canvas> [board...]`: inspect each board in headless Chromium and report
 * the design problems it shows. Errors fail the command; warnings only report.
 */
import { canvasDir, projectRoot, readCanvasIndex } from "../../../canvas.ts";
import { checkBoard, RULES } from "../../../check.ts";
import { inspectCanvas } from "../../../inspect.ts";
import type { Finding, Rule } from "../../../check.ts";
import { defineCommand } from "@lightstart/cli";

const severities = RULES as Record<string, "error" | "warning">;

export default defineCommand({
  description: "Check a canvas's boards for design problems",
  usage: "light design:check <canvas> [board...] [--json] [--rules a,b]",
  args: {
    canvas: { positional: true, description: "Canvas under design/" },
    boards: { positional: true, rest: true, description: "Boards to check (default: every board)" },
    json: { flag: true, description: "Print the findings as JSON" },
    rules: { description: "Only run these rules, comma separated" },
  },
  async run(ctx, { canvas, boards, json, rules }) {
    const projectDir = projectRoot(ctx.projectDir);
    if (!canvas) {
      ctx.log.error("name a canvas: light design:check <canvas> [board...]");
      return 1;
    }
    if (!readCanvasIndex(canvasDir(projectDir, canvas))) {
      ctx.log.error(`design/${canvas} has no canvas.json; run light design:build ${canvas}`);
      return 1;
    }

    const known = Object.keys(RULES);
    let selected: Rule[] | null = null;
    if (rules) {
      const asked = rules.split(",").map((rule) => rule.trim()).filter(Boolean);
      const unknown = asked.filter((rule) => !(rule in severities));
      if (unknown.length > 0) {
        ctx.log.error(`unknown rule${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}; known rules: ${known.join(", ")}`);
        return 1;
      }
      selected = asked as Rule[];
    }

    const only = Array.isArray(boards) ? boards.filter((board) => typeof board === "string") : [];
    try {
      const rendered = await inspectCanvas(projectDir, canvas, only);
      if (rendered.length === 0) {
        ctx.log.error(only.length ? `no board in design/${canvas} matches ${only.join(", ")}` : `design/${canvas} has no boards`);
        return 1;
      }

      const findings = rendered
        .flatMap((board) => checkBoard(board))
        .filter((finding) => selected === null || selected.includes(finding.rule));

      const errors = findings.filter((finding) => finding.severity === "error").length;
      const warnings = findings.length - errors;

      if (json) {
        process.stdout.write(`${JSON.stringify({ boards: rendered.length, errors, warnings, findings: findings.map(plain) }, null, 2)}\n`);
        return errors > 0 ? 1 : 0;
      }

      for (const board of rendered) {
        const own = findings.filter((finding) => finding.board === board.board);
        if (own.length === 0) continue;
        ctx.log.log(board.board);
        for (const rule of known) {
          const group = own.filter((finding) => finding.rule === rule);
          if (group.length === 0) continue;
          ctx.log.log(`  ${rule} (${severities[rule]})`);
          for (const finding of group) ctx.log.log(`    ${finding.selector}: ${finding.message}`);
        }
      }

      ctx.log.log(`${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"} across ${rendered.length} board${rendered.length === 1 ? "" : "s"}`);
      return errors > 0 ? 1 : 0;
    } catch (error) {
      ctx.log.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  },
});

const plain = (finding: Finding): Finding => ({
  rule: finding.rule,
  severity: finding.severity,
  board: finding.board,
  selector: finding.selector,
  message: finding.message,
});
