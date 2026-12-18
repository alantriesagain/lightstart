/**
 * @file Rendering built blueprint map views to PNG: each `blueprints/site/svg/<id>.<theme>.svg`
 * at device scale factor 2, its page sized to the SVG's width and height, into
 * `blueprints/renders/<id>.png`. Playwright is the project's, else the one beside light, through
 * `chromiumFrom` from `@lightstart/design`. Node-only.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromiumFrom } from "@lightstart/design";
import { blueprintsDir } from "./load.ts";
import type { ThemeName } from "./svg.ts";

/** One view's SVG to render and the PNG it writes. */
export type RenderTarget = {
  id: string;
  source: string;
  path: string;
  width: number;
  height: number;
};

/** The views a render writes. */
export type RenderPlan = RenderTarget[];

interface RenderPage {
  goto(url: string, options?: { waitUntil?: string }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(options: { path: string }): Promise<unknown>;
  close(): Promise<void>;
}

interface RenderBrowser {
  newPage(options?: { viewport?: { width: number; height: number }; deviceScaleFactor?: number }): Promise<RenderPage>;
  close(): Promise<void>;
}

interface Chromium {
  launch(options?: { headless?: boolean }): Promise<RenderBrowser>;
}

const dimension = (tag: string, name: "width" | "height", source: string): number => {
  const match = new RegExp(`\\b${name}="([^"]+)"`).exec(tag);
  const value = match ? Number(match[1]) : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${source} has no ${name}`);
  return value;
};

/**
 * The views a render writes, selected by name, with each SVG's width and height read from its
 * root element.
 *
 * @param projectDir The project folder.
 * @param viewIds Every valid view id, in order.
 * @param only View ids to render; every view when empty.
 * @param theme The theme whose SVG is rendered.
 * @returns The views to render and where each PNG goes.
 */
export const planRenders = (
  projectDir: string,
  viewIds: readonly string[],
  only: readonly string[] = [],
  theme: ThemeName = "light",
): RenderPlan => {
  const siteDir = join(blueprintsDir(projectDir), "site");
  const rendersDir = join(blueprintsDir(projectDir), "renders");
  const targets: RenderTarget[] = [];
  for (const id of viewIds) {
    if (only.length > 0 && !only.includes(id)) continue;
    const source = resolve(siteDir, "svg", `${id}.${theme}.svg`);
    const text = readFileSync(source, "utf8");
    const root = /<svg\b[^>]*>/i.exec(text)?.[0] ?? "";
    targets.push({
      id,
      source,
      path: resolve(rendersDir, `${id}.png`),
      width: dimension(root, "width", source),
      height: dimension(root, "height", source),
    });
  }
  return targets;
};

/**
 * Render every planned view to its PNG in headless Chromium at device scale factor 2.
 *
 * @param plan The views to render and their sizes.
 * @param projectDir The project, whose Playwright is used before the one beside light.
 * @returns The plan, once every PNG is written.
 */
export const renderPlan = async (plan: RenderPlan, projectDir: string): Promise<RenderPlan> => {
  if (plan.length === 0) return plan;
  for (const target of plan) mkdirSync(dirname(target.path), { recursive: true });
  const chromium = (await chromiumFrom(projectDir)) as unknown as Chromium;
  const browser = await chromium.launch();
  try {
    for (const target of plan) {
      const page = await browser.newPage({
        viewport: { width: Math.ceil(target.width), height: Math.ceil(target.height) },
        deviceScaleFactor: 2,
      });
      try {
        await page.goto(pathToFileURL(target.source).href, { waitUntil: "load" });
        await page.waitForTimeout(100);
        await page.screenshot({ path: target.path });
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  return plan;
};
