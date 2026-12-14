/**
 * @file The design guide a project keeps at `design/AGENTS.md`: the text light owns between its two
 * markers, refreshed by `light design`, and the project's own section after it, never touched.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The first marker line: everything from here through the end marker is light's to replace. */
export const DESIGN_GUIDE_START = "<!-- light:design start: written by light design, edits inside are replaced -->";

/** The last marker line of the block light owns. */
export const DESIGN_GUIDE_END = "<!-- light:design end -->";

/** The template beside this module, `guide/AGENTS.md`. */
const templatePath = (): string => join(dirname(fileURLToPath(import.meta.url)), "guide", "AGENTS.md");

/**
 * Read the design guide template the package ships.
 *
 * @returns The template text, its markers included.
 */
export const designGuideTemplate = (): string => readFileSync(templatePath(), "utf8");

const sliceBetween = (text: string, start: string, end: string): string | null => {
  const from = text.indexOf(start);
  if (from < 0) return null;
  const to = text.indexOf(end, from + start.length);
  if (to < 0) return null;
  return text.slice(from, to + end.length);
};

/** What a refresh did. */
export type DesignGuideStatus = "created" | "updated" | "unchanged" | "kept";

/** A refreshed guide and what changed. */
export type DesignGuideRefresh = { text: string; status: DesignGuideStatus };

/**
 * Refresh a project's guide with the package's block.
 *
 * A missing guide becomes the whole template. A guide with both markers has everything from the
 * start marker through the end marker replaced, keeping the text before and after it. A guide
 * without both markers is returned untouched, since its owner removed the block on purpose.
 *
 * @param existing The guide's current text, or null when it has none.
 * @param template The package's template text.
 * @returns The text to write and whether it was created, updated, unchanged or kept.
 */
export const refreshDesignGuide = (existing: string | null, template: string): DesignGuideRefresh => {
  if (existing === null) return { text: template, status: "created" };

  const block = sliceBetween(template, DESIGN_GUIDE_START, DESIGN_GUIDE_END);
  const current = sliceBetween(existing, DESIGN_GUIDE_START, DESIGN_GUIDE_END);
  if (block === null || current === null) return { text: existing, status: "kept" };

  const text = existing.slice(0, existing.indexOf(current)) + block + existing.slice(existing.indexOf(current) + current.length);
  return { text, status: text === existing ? "unchanged" : "updated" };
};

/**
 * Write the project's design guide from the package's template, creating `design/` when needed.
 *
 * @param projectDir The project folder.
 * @returns What the write did.
 */
export const writeDesignGuide = (projectDir: string): DesignGuideStatus => {
  const file = join(projectDir, "design", "AGENTS.md");
  const existing = existsSync(file) ? readFileSync(file, "utf8") : null;
  const refreshed = refreshDesignGuide(existing, designGuideTemplate());
  if (refreshed.status === "created" || refreshed.status === "updated") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, refreshed.text);
  }
  return refreshed.status;
};

/** The line in the skill's front matter that marks a project's copy as the package's to refresh. */
export const DESIGN_SKILL_SOURCE = 'source: "@lightstart/design:';

/** The skill beside this module, `skills/design-canvas.md`. */
const skillPath = (): string => join(dirname(fileURLToPath(import.meta.url)), "skills", "design-canvas.md");

/**
 * Read the design-canvas skill the package ships.
 *
 * @returns The skill's text, front matter included.
 */
export const designSkillTemplate = (): string => readFileSync(skillPath(), "utf8");

/**
 * Refresh a project's copy of the design-canvas skill.
 *
 * A missing copy is created. A copy carrying the package's source line is the package's and is
 * replaced when it differs. A copy without it was written by the project's owner and is kept.
 *
 * @param existing The copy's current text, or null when there is none.
 * @param template The package's skill.
 * @returns The text to write and whether it was created, updated, unchanged or kept.
 */
export const refreshDesignSkill = (existing: string | null, template: string): DesignGuideRefresh => {
  if (existing === null) return { text: template, status: "created" };
  if (!existing.includes(DESIGN_SKILL_SOURCE)) return { text: existing, status: "kept" };
  return existing === template ? { text: existing, status: "unchanged" } : { text: template, status: "updated" };
};

/**
 * Write the design-canvas skill into the project at `.claude/skills/design-canvas/SKILL.md`, where
 * Claude Code finds a project's skills, so an agent working the canvases has the workflow without
 * anyone installing it. A link there (to the package's file) is left alone.
 *
 * @param projectDir The project folder.
 * @returns What the write did.
 */
export const writeDesignSkill = (projectDir: string): DesignGuideStatus => {
  const file = join(projectDir, ".claude", "skills", "design-canvas", "SKILL.md");
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) return "kept";
  const existing = existsSync(file) ? readFileSync(file, "utf8") : null;
  const refreshed = refreshDesignSkill(existing, designSkillTemplate());
  if (refreshed.status === "created" || refreshed.status === "updated") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, refreshed.text);
  }
  return refreshed.status;
};
