/**
 * @file `light blueprint:new [template] [--force]`: copy a template into `blueprints/`, write
 * the guide and skill, and print the next command; without a template it lists them.
 */
import { defineCommand } from "@lightstart/cli";
import { writeGuide, writeSkill } from "../../../guide.ts";
import { copyTemplate, projectRoot, templateNames } from "../../../index.ts";

const DESCRIPTIONS: Record<string, string> = {
  blank: "A small system with a flow, a lifecycle, decisions, milestones and a tour",
  "light-app": "A Light app whose controllers, views and models are read from source",
  workspace: "A workspace whose packages and dependencies are read from package.json",
};

const listTemplates = (log: (line: string) => void): void => {
  for (const name of templateNames()) log(`${name}: ${DESCRIPTIONS[name] ?? ""}`);
};

export default defineCommand({
  description: "Start a project's blueprints/ folder from a template",
  usage: "light blueprint:new [template] [--force]",
  args: {
    template: { positional: true, description: "Template to copy (omit to list them)" },
    force: { flag: true, description: "Replace an existing blueprints/blueprint.ts or blueprint.js" },
  },
  async run(ctx, { template, force }) {
    const projectDir = projectRoot(ctx.projectDir);
    if (typeof template !== "string" || template.length === 0) {
      listTemplates((line) => ctx.log.log(line));
      ctx.log.log("usage: light blueprint:new <template> [--force]");
      return 0;
    }
    if (!templateNames().includes(template)) {
      ctx.log.error(`unknown blueprint template "${template}"; templates: ${templateNames().join(", ")}`);
      listTemplates((line) => ctx.log.log(line));
      return 1;
    }
    try {
      copyTemplate(projectDir, template, { force });
    } catch (error) {
      ctx.log.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
    for (const [path, status] of [["blueprints/AGENTS.md", writeGuide(projectDir)], [".claude/skills/software-blueprint/SKILL.md", writeSkill(projectDir)]] as const) {
      if (status === "created" || status === "updated") ctx.log.log(`${path}: ${status}`);
    }
    ctx.log.log(`blueprints/: created from ${template}`);
    ctx.log.log("next: light blueprint");
    return 0;
  },
});
