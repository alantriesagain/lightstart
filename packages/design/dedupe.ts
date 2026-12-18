/**
 * @file Shared stylesheets for a canvas's boards: identical `<style>` blocks are written once as
 * content-hashed CSS beside the boards and linked in their place, so a rebuilt canvas does not
 * repeat the same tokens and components in every board file.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readCanvasIndex } from "./canvas.ts";
import type { DedupeResult } from "./types.ts";

const STYLE = "<style\\b([^>]*)>([\\s\\S]*?)<\\/style>";
const STYLESHEET = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const FORBIDDEN_ATTR = /\b(?:rel|href)\s*=/i;
const GENERATED = /^light-design-[0-9a-f]{16}\.css$/;
const PREFIX = "light-design-";
const HASH_LENGTH = 16;
const LINK = /href\s*=\s*["'](?:\.\/)?(light-design-[0-9a-f]{16}\.css)["']/gi;

const stylePattern = (): RegExp => new RegExp(STYLE, "gi");

const isStyleCss = (attrs: string): boolean => {
  if (FORBIDDEN_ATTR.test(attrs)) return false;
  const match = STYLESHEET.exec(attrs);
  if (!match) return true;
  const type = (match[1] ?? match[2] ?? match[3] ?? "").trim().toLowerCase();
  return type === "" || type === "text/css";
};

const digestOf = (css: string): string => createHash("sha256").update(css).digest("hex").slice(0, HASH_LENGTH);

/**
 * Extract repeated inline styles of a canvas's boards into shared CSS files beside their boards
 * and remove generated stylesheets the current boards no longer link. Unique styles stay inline.
 *
 * @param dir The canvas folder.
 * @returns How many boards the canvas has, how many shared stylesheets it links, and how many boards changed.
 */
export const dedupeCanvas = (dir: string): DedupeResult => {
  const source = readCanvasIndex(dir);
  if (!source) throw new Error(`no canvas.json under ${dir}; build the canvas first`);
  const folder = join(dir, ...source.base.split("/").filter(Boolean));
  const paths = Object.keys(source.index.boards)
    .map((file) => join(folder, file))
    .filter((path) => existsSync(path));
  const groups = new Map<string, { css: string; count: number }>();
  for (const path of paths) {
    const html = readFileSync(path, "utf8");
    for (const match of html.matchAll(stylePattern())) {
      const attrs = match[1] ?? "";
      const css = match[2] ?? "";
      if (!css.trim() || !isStyleCss(attrs)) continue;
      const key = `${dirname(path)}\0${digestOf(css)}`;
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { css, count: 1 });
    }
  }
  const shared = new Map<string, { css: string; count: number }>();
  for (const [key, group] of groups) if (group.count > 1) shared.set(key, group);

  const referenced = new Set<string>();
  const dirs = new Set<string>([folder]);
  let rewritten = 0;
  for (const path of paths) {
    const boardDir = dirname(path);
    dirs.add(boardDir);
    const html = readFileSync(path, "utf8");
    for (const match of html.matchAll(new RegExp(LINK.source, "gi"))) {
      const href = match[1];
      if (href) referenced.add(join(boardDir, href));
    }
    const next = html.replace(stylePattern(), (whole, attrs: string, css: string) => {
      if (!css.trim() || !isStyleCss(attrs)) return whole;
      const digest = digestOf(css);
      const key = `${boardDir}\0${digest}`;
      const group = shared.get(key);
      if (!group) return whole;
      const file = `${PREFIX}${digest}.css`;
      const target = join(boardDir, file);
      if (!referenced.has(target)) {
        writeFileSync(target, group.css);
        referenced.add(target);
      }
      const extra = attrs.trim();
      return `<link rel="stylesheet" href="${file}"${extra ? ` ${extra}` : ""}>`;
    });
    if (next !== html) {
      writeFileSync(path, next);
      rewritten += 1;
    }
  }
  for (const boardDir of dirs) {
    for (const entry of readdirSync(boardDir, { withFileTypes: true })) {
      if (!entry.isFile() || !GENERATED.test(entry.name)) continue;
      const target = join(boardDir, entry.name);
      if (!referenced.has(target)) unlinkSync(target);
    }
  }
  return { boards: paths.length, styles: referenced.size, rewritten };
};
