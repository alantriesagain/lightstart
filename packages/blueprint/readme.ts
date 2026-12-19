/**
 * @file The picture in a project's README: a `<picture>` of one view's light and dark boards
 * between `light:blueprint-readme` markers, linked to that view in the published explorer when
 * the blueprint names `site.url`. The rest of the README is never touched.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/** The line opening the block. */
export const README_START = "<!-- light:blueprint-readme start: written by light blueprint:readme -->";

/** The line closing it. */
export const README_END = "<!-- light:blueprint-readme end -->";

/** What the block shows. */
export type ReadmeBlock = {
  /** The view's id, such as `map` or `map.backend`. */
  view: string;
  title: string;
  /** The board paths relative to the README. */
  light: string;
  dark: string;
  /** The published explorer, when there is one. */
  url?: string;
};

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The explorer's address of a view. */
const viewLink = (url: string, view: string): string => {
  const base = url.endsWith("/") ? url : `${url}/`;
  if (view === "map") return `${base}#/map`;
  if (view === "layers") return `${base}#/layers`;
  const [kind, ...rest] = view.split(".");
  const id = encodeURIComponent(rest.join("."));
  if (kind === "map") return `${base}#/map/${id}`;
  if (kind === "flow") return `${base}#/flows/${id}`;
  if (kind === "machine") return `${base}#/lifecycles/${id}`;
  if (kind === "data") return `${base}#/data/${id}`;
  return base;
};

/** The block's markdown, markers included. */
export const readmeBlock = (block: ReadmeBlock): string => {
  const picture =
    `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${escape(block.dark)}">\n` +
    `  <img alt="${escape(block.title)}" src="${escape(block.light)}">\n</picture>`;
  const body = block.url ? `<a href="${escape(viewLink(block.url, block.view))}">\n${picture}\n</a>` : picture;
  return `${README_START}\n${body}\n${README_END}`;
};

/**
 * The README with the block in place: replaced between the markers, or appended at the end.
 *
 * @param existing The README's text.
 * @param block The block, markers included.
 * @returns The new text.
 */
export const placeBlock = (existing: string, block: string): string => {
  const from = existing.indexOf(README_START);
  const to = existing.indexOf(README_END, from);
  if (from !== -1 && to !== -1) return existing.slice(0, from) + block + existing.slice(to + README_END.length);
  return `${existing.replace(/\s*$/, "")}\n\n${block}\n`;
};

/**
 * Write a view's picture into a README.
 *
 * @param projectDir The project folder.
 * @param options The README (relative to the project), the view, its title and the explorer's URL.
 * @returns The README's path relative to the project, and whether its text changed.
 */
export const writeReadme = (
  projectDir: string,
  options: { file: string; view: string; title: string; url?: string },
): { file: string; changed: boolean } => {
  const readme = join(projectDir, options.file);
  const from = dirname(readme);
  const board = (theme: string): string => relative(from, join(projectDir, "blueprints", "site", "svg", `${options.view}.${theme}.svg`)).split(sep).join("/");
  if (!existsSync(join(projectDir, "blueprints", "site", "svg", `${options.view}.light.svg`))) {
    throw new Error(`no board blueprints/site/svg/${options.view}.light.svg; run light blueprint:build`);
  }
  const existing = existsSync(readme) ? readFileSync(readme, "utf8") : "";
  const text = placeBlock(existing, readmeBlock({ view: options.view, title: options.title, light: board("light"), dark: board("dark"), ...(options.url ? { url: options.url } : {}) }));
  if (text !== existing) writeFileSync(readme, text);
  return { file: options.file, changed: text !== existing };
};
