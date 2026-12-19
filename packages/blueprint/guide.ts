/**
 * @file The blueprint guide and skill a project gets: `blueprints/AGENTS.md`, whose part between the
 * `light:blueprint` markers is refreshed from the package while the rest is the project's, and
 * `.claude/skills/software-blueprint/SKILL.md`, refreshed while it carries the package's source
 * line. Node-only.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The line opening the light-owned part of `blueprints/AGENTS.md`. */
export const GUIDE_START = "<!-- light:blueprint start: written by light blueprint, edits inside are replaced -->";

/** The line closing it. */
export const GUIDE_END = "<!-- light:blueprint end -->";

/** The front-matter line that marks a skill copy as the package's. */
export const SKILL_SOURCE = 'source: "@lightstart/blueprint:';

/** What a refresh did: wrote a new file, replaced the light-owned part, found it current, or left an owner's file alone. */
export type RefreshStatus = "created" | "updated" | "unchanged" | "kept";

const own = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const between = (text: string, start: string, end: string): string | null => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from);
  return from === -1 || to === -1 ? null : text.slice(from, to + end.length);
};

/**
 * The guide refreshed from the template: the light-owned part replaced, the rest kept; a file
 * without both markers is the project's and is kept.
 *
 * @param existing The current file, or null when there is none.
 * @param template The package's guide.
 * @returns The new text and what happened.
 */
export const refreshGuide = (existing: string | null, template: string): { text: string; status: RefreshStatus } => {
  if (existing === null) return { text: template, status: "created" };
  const block = between(template, GUIDE_START, GUIDE_END);
  const current = between(existing, GUIDE_START, GUIDE_END);
  if (block === null || current === null) return { text: existing, status: "kept" };
  const text = existing.replace(current, () => block);
  return { text, status: text === existing ? "unchanged" : "updated" };
};

/**
 * The skill refreshed from the template while the copy carries the package's source line.
 *
 * @param existing The current file, or null when there is none.
 * @param template The package's skill.
 * @returns The new text and what happened.
 */
export const refreshSkill = (existing: string | null, template: string): { text: string; status: RefreshStatus } => {
  if (existing === null) return { text: template, status: "created" };
  if (!existing.includes(SKILL_SOURCE)) return { text: existing, status: "kept" };
  return { text: template, status: existing === template ? "unchanged" : "updated" };
};

const write = (file: string, refreshed: { text: string; status: RefreshStatus }): RefreshStatus => {
  if (refreshed.status === "created" || refreshed.status === "updated") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, refreshed.text);
  }
  return refreshed.status;
};

/** Write or refresh `blueprints/AGENTS.md` in a project. */
export const writeGuide = (projectDir: string): RefreshStatus => {
  const file = join(projectDir, "blueprints", "AGENTS.md");
  return write(file, refreshGuide(existsSync(file) ? readFileSync(file, "utf8") : null, readFileSync(own("./guide/AGENTS.md"), "utf8")));
};

/** Write or refresh `.claude/skills/software-blueprint/SKILL.md` in a project; a link is the owner's. */
export const writeSkill = (projectDir: string): RefreshStatus => {
  const file = join(projectDir, ".claude", "skills", "software-blueprint", "SKILL.md");
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) return "kept";
  return write(file, refreshSkill(existsSync(file) ? readFileSync(file, "utf8") : null, readFileSync(own("./skills/software-blueprint.md"), "utf8")));
};
