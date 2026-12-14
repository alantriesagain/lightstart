// node-only
/**
 * @file The design guide: the package's template, and how a project's copy is refreshed without
 * touching the text before or after light's markers.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { DESIGN_GUIDE_END, DESIGN_GUIDE_START, DESIGN_SKILL_SOURCE, designGuideTemplate, designSkillTemplate, refreshDesignGuide, refreshDesignSkill, writeDesignGuide, writeDesignSkill } from "../guide.ts";

const template = designGuideTemplate();
eq("the template has the start marker once", String(template.split(DESIGN_GUIDE_START).length - 1), "1");
eq("the template has the end marker once", String(template.split(DESIGN_GUIDE_END).length - 1), "1");
ok("the start marker comes before the end marker", template.indexOf(DESIGN_GUIDE_START) < template.indexOf(DESIGN_GUIDE_END));

const block = template.slice(template.indexOf(DESIGN_GUIDE_START), template.indexOf(DESIGN_GUIDE_END) + DESIGN_GUIDE_END.length);

const created = refreshDesignGuide(null, template);
eq("a missing guide is created", created.status, "created");
eq("a missing guide becomes the whole template", created.text, template);

const before = "# My notes\n\nKeep this.\n";
const after = "\n\n# This project's design\n\nOur brief.\n";
const stale = `${before}${DESIGN_GUIDE_START}\nold light text\n${DESIGN_GUIDE_END}${after}`;
const updated = refreshDesignGuide(stale, template);
eq("a guide with both markers is updated", updated.status, "updated");
eq("the block is replaced", updated.text.slice(updated.text.indexOf(DESIGN_GUIDE_START), updated.text.indexOf(DESIGN_GUIDE_END) + DESIGN_GUIDE_END.length), block);
ok("the text before the block survives", updated.text.startsWith(before));
ok("the text after the block survives", updated.text.endsWith(after));
ok("the old block is gone", !updated.text.includes("old light text"));

const current = `${before}${block}${after}`;
const unchanged = refreshDesignGuide(current, template);
eq("an identical guide is unchanged", unchanged.status, "unchanged");
eq("an unchanged guide keeps its text", unchanged.text, current);

const kept = refreshDesignGuide("a guide with no markers\n", template);
eq("a guide without both markers is kept", kept.status, "kept");
eq("a kept guide is untouched", kept.text, "a guide with no markers\n");

const one = refreshDesignGuide(`${DESIGN_GUIDE_START}\nno end\n`, template);
eq("one marker alone is kept", one.status, "kept");
eq("one marker alone is untouched", one.text, `${DESIGN_GUIDE_START}\nno end\n`);

const root = mkdtempSync(join(tmpdir(), "light-design-guide-"));
try {
  const file = join(root, "design", "AGENTS.md");
  eq("write creates a missing guide", writeDesignGuide(root), "created");
  ok("the design folder is made", existsSync(file));
  eq("the written guide is the template", readFileSync(file, "utf8"), template);
  eq("a second write changes nothing", writeDesignGuide(root), "unchanged");

  writeFileSync(file, `${before}${DESIGN_GUIDE_START}\nold\n${DESIGN_GUIDE_END}${after}`);
  eq("a write refreshes the block", writeDesignGuide(root), "updated");
  const written = readFileSync(file, "utf8");
  ok("the disk keeps the project's text before the block", written.startsWith(before));
  ok("the disk keeps the project's text after the block", written.endsWith(after));

  writeFileSync(file, "the owner removed the block\n");
  eq("an owner's guide without the block is kept", writeDesignGuide(root), "kept");
  eq("the disk is left alone", readFileSync(file, "utf8"), "the owner removed the block\n");
} finally {
  rmSync(root, { recursive: true, force: true });
}

const skill = designSkillTemplate();
ok("the skill carries the source line that marks a copy as the package's", skill.includes(DESIGN_SKILL_SOURCE));
ok("the skill says never to run build.mjs alone", skill.includes("Never run a canvas's `build.mjs` yourself"));
ok("the guide names the build command and the skill", template.includes("light design:build <canvas>") && template.includes(".claude/skills/design-canvas/SKILL.md"));
eq("a missing skill is created", refreshDesignSkill(null, skill).status, "created");
eq("the package's copy, changed, is updated", refreshDesignSkill(`---\n${DESIGN_SKILL_SOURCE} old"\n---\nold\n`, skill).status, "updated");
eq("the package's copy, current, is unchanged", refreshDesignSkill(skill, skill).status, "unchanged");
eq("an owner's own skill is kept", refreshDesignSkill("---\nname: design-canvas\n---\nmine\n", skill).status, "kept");

const project = mkdtempSync(join(tmpdir(), "light-design-skill-"));
try {
  const file = join(project, ".claude", "skills", "design-canvas", "SKILL.md");
  eq("write installs the skill", writeDesignSkill(project), "created");
  eq("the installed skill is the package's", readFileSync(file, "utf8"), skill);
  eq("a second write changes nothing", writeDesignSkill(project), "unchanged");
  writeFileSync(file, "---\nname: design-canvas\n---\nthe owner's own\n");
  eq("an owner's skill is kept on write", writeDesignSkill(project), "kept");
  eq("its text is left alone", readFileSync(file, "utf8"), "---\nname: design-canvas\n---\nthe owner's own\n");
  rmSync(file);
  symlinkSync(join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "design-canvas.md"), file);
  eq("a link to the package's file is kept", writeDesignSkill(project), "kept");
} finally {
  rmSync(project, { recursive: true, force: true });
}

done();
