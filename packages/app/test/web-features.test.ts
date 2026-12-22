// node-only
/**
 * @file A built web page bundles only the host features its config uses: a
 * memory app without transitions or arguments carries none of their code, and
 * the same fixture with every feature on carries each, both booting under
 * `openBuilt` without an error.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, createBuildExtension } from "@lightstart/build";
import { done, ok } from "@lightstart/test/assert.ts";
import appBuild from "../cli/extend/build.ts";
import { openBuilt } from "../web/test.ts";

const fixture = fileURLToPath(new URL("./fixtures/web-js", import.meta.url));
const typed = fileURLToPath(new URL("./fixtures/web", import.meta.url));
const rpc = fileURLToPath(new URL("../../rpc", import.meta.url));

const copy = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-app-web-features-"));
  cpSync(fixture, project, {
    recursive: true,
    filter: (path) => !path.includes("node_modules") && !path.includes("/.light") && !path.includes("/.deployed"),
  });
  const modules = join(project, "node_modules");
  mkdirSync(modules);
  const source = join(typed, "node_modules");
  for (const name of readdirSync(source)) {
    if (name === "@lightstart") {
      mkdirSync(join(modules, name));
      for (const sub of readdirSync(join(source, name))) symlinkSync(realpathSync(join(source, name, sub)), join(modules, name, sub), "dir");
    } else symlinkSync(realpathSync(join(source, name)), join(modules, name), "dir");
  }
  symlinkSync(rpc, join(modules, "@lightstart", "rpc"), "dir");
  return project;
};

const writeApp = (project: string, source: string): void => {
  writeFileSync(join(project, "src", "app.js"), source);
};

const MEMORY = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web", stores: { main: { adapter: "memory" } } });\n';
const EVERYTHING = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web", transitions: true, worker: true, args: { greeting: { default: "hi" } }, stores: { main: { adapter: "indexeddb" }, archive: { adapter: "memory" } } });\n';
const THEME_OBJECT = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web", theme: { color: { primary: "#123456" } }, stores: { main: { adapter: "memory" } } });\n';
const DAISY = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web", theme: "daisy", stores: { main: { adapter: "memory" } } });\n';
const UNSPOKEN = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web" });\n';
const WORKER_NO_MODELS = 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", title: "Fixture Web", host: "web", worker: true });\n';

const builtChunkOf = (dir: string): string => {
  const html = readFileSync(join(dir, "index.html"), "utf8");
  const found = /<script[^>]+src="([^"]+\.js)"/.exec(html);
  if (found?.[1] === undefined) throw new Error("the built page names no script");
  return found[1].replace(/^\/+/, "");
};

interface BuiltProject {
  project: string;
  dir: string;
  entry: string;
  sources: string[];
  files: Array<{ path: string; source: string }>;
}

const buildFixture = async (source: string, prepare?: (project: string) => void): Promise<BuiltProject> => {
  const project = copy();
  writeApp(project, source);
  prepare?.(project);
  const api = createBuildExtension({ root: project, minify: false });
  await appBuild.setup(undefined as never, { prerender: false } as never, api);
  const report = await build({ root: project, minify: false }, api);
  const scripts = report.files.filter((file) => file.path.endsWith(".js"));
  const files = scripts.map((file) => ({ path: file.path.replace(/^\/+/, ""), source: readFileSync(join(report.dir, file.path), "utf8") }));
  return { project, dir: report.dir, entry: builtChunkOf(report.dir), sources: files.map((file) => file.source), files };
};

/** Strip the fixture down to a single root view and no models, controllers, seeds or routes. */
const noModels = (project: string): void => {
  const src = join(project, "src");
  for (const name of ["models", "controllers", "views", "seed.js", "seed.dev.js", "routes.js"]) rmSync(join(src, name), { recursive: true, force: true });
  mkdirSync(join(src, "views"), { recursive: true });
  writeFileSync(
    join(src, "views", "app-root.js"),
    'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppRoot extends View {\n  render() {\n    return html`<p>No models</p>`;\n  }\n}\n\nView.register("app-root", AppRoot);\n',
  );
};

const DEFAULT_THEME = "#c2410c";
const DAISY_THEME = "#491eff";
const NEOBRUTALIST_THEME = "#faf5f0";
const GRUVBOX_THEME = "#fabd2f";

const IDB = "_expectedStores";
const WORKER = "WorkerConnection";
const MORPH = "light-morph";
const ARGV = "takes the rest, so it must be the last positional";

const main = async (): Promise<void> => {
  const plain = await buildFixture(MEMORY);
  try {
    ok("a memory app carries no IndexedDB adapter", !plain.sources.some((script) => script.includes(IDB)));
    ok("a memory app carries no worker connection", !plain.sources.some((script) => script.includes(WORKER)));
    ok("an app without transitions carries no morph styles", !plain.sources.some((script) => script.includes(MORPH)));
    ok("an app without args carries no argv parser", !plain.sources.some((script) => script.includes(ARGV)));
    ok("an app with the default theme carries only the default preset", plain.sources.some((script) => script.includes(DEFAULT_THEME)) && !plain.sources.some((script) => script.includes(DAISY_THEME) || script.includes(NEOBRUTALIST_THEME) || script.includes(GRUVBOX_THEME)));
    const page = await openBuilt(plain.dir, "/");
    try {
      ok("the plain built page boots without an error", page.errors.length === 0 && page.failed.length === 0);
      ok("the plain built page draws the app", (await page.text()).includes("Seeded note"));
    } finally {
      await page.close();
    }
  } finally {
    rmSync(plain.project, { recursive: true, force: true });
  }

  const themeless = await buildFixture(THEME_OBJECT);
  try {
    ok("a theme object imports no preset module and builds no preset chunk", !themeless.sources.some((script) => script.includes(DEFAULT_THEME) || script.includes(DAISY_THEME) || script.includes(NEOBRUTALIST_THEME) || script.includes(GRUVBOX_THEME)));
  } finally {
    rmSync(themeless.project, { recursive: true, force: true });
  }

  const daisy = await buildFixture(DAISY);
  try {
    ok("a named preset carries only that preset", daisy.sources.some((script) => script.includes(DAISY_THEME)) && !daisy.sources.some((script) => script.includes(DEFAULT_THEME) || script.includes(NEOBRUTALIST_THEME) || script.includes(GRUVBOX_THEME)));
  } finally {
    rmSync(daisy.project, { recursive: true, force: true });
  }

  const withModels = await buildFixture(UNSPOKEN);
  try {
    ok("an app with models and an unsaid adapter carries the IndexedDB adapter", withModels.sources.some((script) => script.includes(IDB)));
    const entryPath = withModels.entry.replace(/^\.\//, "").replace(/^\/+/, "");
    ok("and the IndexedDB adapter is in the entry, with no separate indexeddb chunk", withModels.files.some((file) => file.path === entryPath && file.source.includes(IDB)) && !withModels.files.some((file) => file.path !== entryPath && file.source.includes(IDB)));
  } finally {
    rmSync(withModels.project, { recursive: true, force: true });
  }

  const pageNoModels = await buildFixture(UNSPOKEN, noModels);
  try {
    ok("a page with no models and an unsaid adapter carries no IndexedDB adapter", !pageNoModels.sources.some((script) => script.includes(IDB)));
  } finally {
    rmSync(pageNoModels.project, { recursive: true, force: true });
  }

  const workerNoModels = await buildFixture(WORKER_NO_MODELS, noModels);
  try {
    const workerBundle = workerNoModels.files.find((file) => file.path === "worker.js");
    ok("a worker app with no models builds its worker", workerBundle !== undefined && workerBundle.source.length > 0);
    ok("a worker app with no models carries no IndexedDB adapter in the page or worker", !workerNoModels.sources.some((script) => script.includes(IDB)));
  } finally {
    rmSync(workerNoModels.project, { recursive: true, force: true });
  }

  const rich = await buildFixture(EVERYTHING);
  try {
    const source = readFileSync(join(rich.dir, rich.entry), "utf8");
    ok("the worker build carries the IndexedDB adapter its stores name", rich.sources.some((script) => script.includes(IDB)));
    ok("a worker app's page entry carries no IndexedDB adapter", !source.includes(IDB));
    ok("the app with worker: true carries the worker connection", source.includes(WORKER));
    ok("the app with transitions carries the morph styles", source.includes(MORPH));
    ok("the app with args carries the argv parser", source.includes(ARGV));
    ok("the worker entry is built beside the page", existsSync(join(rich.dir, "worker.js")));
    const page = await openBuilt(rich.dir, "/");
    try {
      ok("the feature-rich built page boots without an error", page.errors.length === 0 && page.failed.length === 0);
      ok("the feature-rich built page draws the app", (await page.text()).includes("Seeded note"));
    } finally {
      await page.close();
    }
  } finally {
    rmSync(rich.project, { recursive: true, force: true });
  }
  done();
};

await main();
