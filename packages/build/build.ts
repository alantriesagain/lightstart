/**
 * @file `build`: read a page, bundle its modules and stylesheets through its importmap, copy
 * `public/`, write the rewritten page, then hand the outputs to the kept build folder.
 */
import { existsSync, promises as fs } from "node:fs";
import { dirname, isAbsolute, parse, relative, resolve } from "node:path";
import { bundleModules, bundleStyles } from "./bundle.ts";
import { generateBuildId } from "./build-id.ts";
import { BuildSteps } from "./extension.ts";
import type { BuildExtension, BuildExtensionOptions } from "./extension.ts";
import { parsePage, renderPage } from "./html.ts";
import { parseImportMap } from "./importmap.ts";
import type { BuildContext, BuildFile, BuildLog, BuildOptions, BuildReport, BuildStep } from "./types.ts";
import { cleanupOldBuilds, updateCurrent } from "./versioning.ts";

const readPage = async (ctx: BuildContext): Promise<void> => {
  const html = await fs.readFile(ctx.pagePath, "utf8");
  ctx.parsed = parsePage(html, dirname(ctx.pagePath), ctx.root);
  ctx.importMap = ctx.parsed.importMapText === null ? { imports: {} } : parseImportMap(ctx.parsed.importMapText);
  ctx.moduleOutputs = ctx.parsed.modules.map(() => undefined);
  ctx.styleOutputs = ctx.parsed.stylesheets.map(() => undefined);
};

/** Copy a folder into the outputs, following symbolic links (a folder linked from elsewhere ships its files); a link back into a folder being copied is skipped. */
const copyDirectory = async (ctx: BuildContext, absolute: string, prefix: string, visiting: ReadonlySet<string> = new Set()): Promise<void> => {
  const real = await fs.realpath(absolute);
  if (visiting.has(real)) return;
  const inside = new Set([...visiting, real]);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  for (const entry of entries) {
    const source = resolve(absolute, entry.name);
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const target = entry.isSymbolicLink() ? await fs.stat(source).catch(() => null) : entry;
    if (target === null) continue;
    if (target.isDirectory()) {
      await copyDirectory(ctx, source, rel, inside);
      continue;
    }
    if (!target.isFile() || ctx.outputs.has(rel)) continue;
    ctx.outputs.set(rel, await fs.readFile(source));
  }
};

const copyPublic = async (ctx: BuildContext): Promise<void> => {
  const publicDir = resolve(ctx.root, "public");
  if (existsSync(publicDir)) await copyDirectory(ctx, publicDir, "");
};

const rootUrl = (base: string, url: string): string => {
  if (base === "" || !url.startsWith("/") || url.startsWith("//")) return url;
  if (url === base || url.startsWith(`${base}/`)) return url;
  return `${base}${url}`;
};

const ATTRIBUTE_URL = /(\b(?:href|src)\s*=\s*)(["'])(\/(?!\/)[^"']*)\2/gi;

/** Put the build's base before every root-relative `href` and `src` in the page; unchanged with no base. */
const withBase = (html: string, base: string): string => (base === "" ? html : html.replace(ATTRIBUTE_URL, (_match, lead: string, quote: string, url: string) => `${lead}${quote}${rootUrl(base, url)}${quote}`));

const pageUrl = (ctx: BuildContext, output: string): string => {
  const from = dirname(relative(ctx.root, ctx.pagePath)).split("\\").join("/");
  const url = relative(from === "" ? "." : from, output).split("\\").join("/");
  return url.startsWith(".") ? url : `./${url}`;
};

/** A source URL from the site's root keeps its output there too, so the page loads its bundles from any path it is served at (an SPA's `404.html`). */
const outputUrl = (ctx: BuildContext, source: string | undefined, output: string): string =>
  source !== undefined && source.startsWith("/") && !source.startsWith("//") ? `/${output}` : pageUrl(ctx, output);

const writePage = async (ctx: BuildContext): Promise<void> => {
  const modules = ctx.moduleOutputs.map((output, index) => {
    const module = ctx.parsed.modules[index];
    return output === undefined ? undefined : outputUrl(ctx, module?.kind === "external" ? module.src : undefined, output);
  });
  const styles = ctx.styleOutputs.map((output, index) => (output === undefined ? undefined : outputUrl(ctx, ctx.parsed.stylesheets[index]?.href, output)));
  const preloads = ctx.modulePreloads.map((output) => `/${output}`);
  const html = withBase(renderPage(ctx.parsed, modules, styles, preloads), ctx.base);
  ctx.outputs.set(relative(ctx.root, ctx.pagePath).split("\\").join("/"), html);
};

const writeBuild = async (ctx: BuildContext): Promise<void> => {
  if (ctx.flat) {
    await fs.rm(ctx.outDir, { recursive: true, force: true });
  } else {
    await fs.mkdir(ctx.buildDir, { recursive: true });
  }
  for (const [path, content] of ctx.outputs) {
    const destination = resolve(ctx.buildDir, path);
    await fs.mkdir(dirname(destination), { recursive: true });
    await fs.writeFile(destination, content);
  }
  if (!ctx.flat) {
    await updateCurrent(ctx.outDir, ctx.id);
    await cleanupOldBuilds(ctx.outDir, ctx.keep);
  }
  ctx.log(`wrote ${ctx.outputs.size} files to ${ctx.buildDir}`);
};

const throwFlatUnsafe = (dir: string): never => {
  if (parse(dir).root === dir) throw new Error(`--flat cannot write to the filesystem root "${dir}"`);
  throw new Error(`--flat cannot write to "${dir}": it is the app root or a parent of it; choose a folder that is not the root or above it`);
};

/** Refuse a flat folder that is the app root, a parent of it, or the filesystem root, before anything is removed. */
const assertFlatSafe = (root: string, outDir: string): void => {
  const dir = resolve(outDir);
  if (parse(dir).root === dir) throwFlatUnsafe(dir);
  const up = relative(dir, resolve(root));
  if (up === "" || (!up.startsWith("..") && !isAbsolute(up))) throwFlatUnsafe(dir);
};

const uniqueId = async (outDir: string): Promise<string> => {
  const base = generateBuildId();
  let id = base;
  let attempt = 2;
  while (existsSync(resolve(outDir, "builds", id))) {
    id = `${base}-${attempt}`;
    attempt += 1;
  }
  return id;
};

const byteLength = (content: Uint8Array | string): number => (typeof content === "string" ? Buffer.byteLength(content) : content.byteLength);

const builtInSteps = (): BuildStep[] => [
  { name: "page", run: readPage },
  { name: "modules", run: bundleModules },
  { name: "stylesheets", run: bundleStyles },
  { name: "public", run: copyPublic },
  { name: "html", run: writePage },
  { name: "write", run: writeBuild },
];

const resolvedOptions = (options: BuildOptions): BuildExtensionOptions => {
  const root = resolve(options.root);
  const keep = options.keep ?? 5;
  return {
    root,
    page: options.page ?? "index.html",
    outDir: resolve(root, options.outDir ?? ".deployed"),
    minify: options.minify ?? true,
    keep: Number.isFinite(keep) ? Math.max(1, keep) : 5,
    flat: options.flat ?? false,
    base: options.base ?? "",
    hosting: options.hosting ?? true,
  };
};

/** The api `light build` hands an extension: the built-in steps, the resolved options, `spa` and empty data. */
export const createBuildExtension = (options: BuildOptions): BuildExtension => ({
  steps: new BuildSteps(builtInSteps()),
  options: resolvedOptions(options),
  mode: "spa",
  data: new Map<string, unknown>(),
});

const runBuild = async (extension: BuildExtension, log: BuildLog): Promise<BuildReport> => {
  const started = Date.now();
  const { root, page, minify, base, flat } = extension.options;
  // An extension may set a relative outDir during setup: it is the app root's, like --out.
  const outDir = resolve(root, extension.options.outDir);
  const keep = Number.isFinite(extension.options.keep) ? Math.max(1, extension.options.keep) : 5;
  const pagePath = resolve(root, page);
  if (flat) assertFlatSafe(root, outDir);
  const id = flat ? generateBuildId() : await uniqueId(outDir);
  const buildDir = flat ? outDir : resolve(outDir, "builds", id);

  const ctx: BuildContext = {
    root,
    page,
    pagePath,
    outDir,
    buildDir,
    id,
    minify,
    keep,
    flat,
    base,
    mode: extension.mode,
    data: extension.data,
    importMap: { imports: {} },
    parsed: parsePage("", dirname(pagePath)),
    moduleOutputs: [],
    modulePreloads: [],
    styleOutputs: [],
    outputs: new Map<string, Uint8Array | string>(),
    log,
  };

  for (const step of extension.steps.list()) await step.run(ctx);

  const files: BuildFile[] = [...ctx.outputs.entries()]
    .map(([path, content]) => ({ path, bytes: byteLength(content) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { id, dir: buildDir, files, ms: Date.now() - started };
};

/**
 * Build a page and its assets into `<root>/<outDir>/builds/<id>/`, point `current` at it, and prune old builds.
 * `steps` adds steps before `write`; `mode` and `data` are what the steps read. When `extension` is
 * given it is the api the command already widened, and its options, mode, data and steps are used.
 */
export const build = async (options: BuildOptions, extension?: BuildExtension): Promise<BuildReport> => {
  const log = options.log ?? (() => undefined);
  if (extension !== undefined) return await runBuild(extension, log);
  const created = createBuildExtension(options);
  created.mode = options.mode ?? "spa";
  created.data = options.data ?? new Map<string, unknown>();
  for (const step of options.steps ?? []) created.steps.add(step);
  return await runBuild(created, log);
};

export type { BuildContext, BuildFile, BuildLog, BuildOptions, BuildReport, BuildStep } from "./types.ts";
export type { BuildExtension, BuildExtensionOptions } from "./extension.ts";
export type { ImportMap } from "./importmap.ts";
