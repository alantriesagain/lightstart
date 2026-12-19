// node-only
/**
 * @file The project's blueprint guide and skill: marker-only refreshes keep the project's text,
 * an owner's skill without the source line stays, and writing into a project creates and
 * preserves both.
 */
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { GUIDE_END, GUIDE_START, refreshGuide, refreshSkill, SKILL_SOURCE, writeGuide, writeSkill } from "../guide.ts";

const template = `head\n${GUIDE_START}\npackage rules\n${GUIDE_END}\ntail`;

const created = refreshGuide(null, template);
eq("refreshGuide creates a missing guide", JSON.stringify(created), JSON.stringify({ text: template, status: "created" }));
const existing = `before\n${GUIDE_START}\nold rules\n${GUIDE_END}\nafter`;
const updated = refreshGuide(existing, template);
eq("refreshGuide reports an update", updated.status, "updated");
ok("refreshGuide replaces only between the markers", updated.text.startsWith("before\n") && updated.text.endsWith("\nafter") && updated.text.includes("package rules") && !updated.text.includes("old rules"));
eq("refreshGuide answers unchanged for the same block", JSON.stringify(refreshGuide(updated.text, template)), JSON.stringify({ text: updated.text, status: "unchanged" }));
const kept = refreshGuide("my own guide", template);
eq("refreshGuide keeps a guide without markers", JSON.stringify(kept), JSON.stringify({ text: "my own guide", status: "kept" }));

const skillTemplate = `---\nname: software-blueprint\n${SKILL_SOURCE} tested"\n---\n\n# Body\n`;
eq("refreshSkill creates a missing skill", JSON.stringify(refreshSkill(null, skillTemplate)), JSON.stringify({ text: skillTemplate, status: "created" }));
eq("refreshSkill answers unchanged for the same copy", refreshSkill(skillTemplate, skillTemplate).status, "unchanged");
const owned = refreshSkill("# My own skill\n", skillTemplate);
eq("refreshSkill keeps an owner's copy without the source line", JSON.stringify(owned), JSON.stringify({ text: "# My own skill\n", status: "kept" }));
const stale = `---\nname: software-blueprint\n${SKILL_SOURCE} old"\n---\nold\n`;
eq("refreshSkill updates a copy carrying the source line", JSON.stringify(refreshSkill(stale, skillTemplate)), JSON.stringify({ text: skillTemplate, status: "updated" }));

const root = mkdtempSync(join(tmpdir(), "light-blueprint-guide-"));
try {
  eq("writeGuide creates blueprints/AGENTS.md", writeGuide(root), "created");
  const guidePath = join(root, "blueprints", "AGENTS.md");
  ok("the written guide carries both markers", existsSync(guidePath) && readFileSync(guidePath, "utf8").includes(GUIDE_START) && readFileSync(guidePath, "utf8").includes(GUIDE_END));
  writeFileSync(guidePath, `# Mine\n\n${GUIDE_START}\nold\n${GUIDE_END}\n\nKeep me.\n`);
  eq("writeGuide updates the light-owned part", writeGuide(root), "updated");
  const refreshed = readFileSync(guidePath, "utf8");
  ok("writeGuide keeps the project's text around the markers", refreshed.includes("# Mine") && refreshed.includes("Keep me.") && !refreshed.includes("\nold\n"));
  eq("writeGuide is unchanged on a second run", writeGuide(root), "unchanged");

  eq("writeSkill creates the project skill", writeSkill(root), "created");
  const skillPath = join(root, ".claude", "skills", "software-blueprint", "SKILL.md");
  ok("the written skill carries the source line", existsSync(skillPath) && readFileSync(skillPath, "utf8").includes(SKILL_SOURCE));
  const ownerTarget = join(root, "owner-skill.md");
  writeFileSync(ownerTarget, "# Owner skill\n");
  rmSync(skillPath);
  symlinkSync(ownerTarget, skillPath);
  eq("writeSkill keeps a skill that is a symbolic link", writeSkill(root), "kept");
  ok("the skill symlink is left in place", lstatSync(skillPath).isSymbolicLink() && readFileSync(skillPath, "utf8") === "# Owner skill\n");
} finally {
  rmSync(root, { recursive: true, force: true });
}

done();
