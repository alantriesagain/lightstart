/**
 * @file The web host's part of the generation: `.light/main.ts`, which starts
 * the manifest with `@lightstart/app/web`, imports only the preset module the
 * app names (or none for a theme object), and, for a worker app, writes
 * `.light/worker.js` with the adapter types its stores need; and, for a
 * project on a package that declares `light.tags`, the tags its views write
 * as `.light/components.ts` and `.light/components.css`. The root view is the
 * page's tag, so the manifest carries no class for it.
 */

import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { icon } from "@lightstart/light/theme/icons.js";
import type { IconEntry } from "@lightstart/light/theme";
import { connectPathIn, dependencyNames, extensionPackages, isProjectApp, packageJsonOf, workerPathIn } from "../node/generate.ts";
import type { AppSource, GenerationHelpers, HostGeneration, HostPrepared } from "../node/generate.ts";
import { collectionOf, ownIcons, scanIcons } from "../node/icons.ts";
import { sourceExtension } from "../node/source.ts";
import type { ScannedIcons } from "../node/icons.ts";
import { scanSync } from "../node/sync.ts";

interface TagEntry {
  module: string;
  style: string | null;
  extends: string | null;
  uses: string[];
  loads: string[];
}

interface PackageTagEntry extends TagEntry {
  package: string;
}

type RawTagTable = Record<string, TagEntry>;

type TagTable = Record<string, PackageTagEntry>;

const WRITTEN = /<\s*([a-z][a-z0-9]*(?:-[a-z0-9]+)+)/g;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/** One adapter type a declared package ships, as the entry imports and instantiates it. */
interface AdapterImport {
  adapter: string;
  specifier: string;
  exported: string;
}

/** Every adapter type `info` needs from the packages the project declares under `light.adapters`. */
const projectAdapterTypes = (project: string, info: { readonly adapterNames: readonly string[]; readonly adapterFunction: boolean }): AdapterImport[] => {
  const wanted = info.adapterFunction ? null : new Set(info.adapterNames);
  const require = createRequire(join(project, "package.json"));
  const found: AdapterImport[] = [];
  const seen = new Map<string, string>();
  for (const name of dependencyNames(project)) {
    const path = packageJsonOf(require, name);
    if (path === null) continue;
    const pkg = readJson(path);
    if (!isRecord(pkg) || !isRecord(pkg["light"])) continue;
    const adapters = pkg["light"]["adapters"];
    if (!isRecord(adapters)) continue;
    for (const [adapter, value] of Object.entries(adapters)) {
      if (typeof value !== "string") continue;
      if (wanted !== null && !wanted.has(adapter)) continue;
      const hash = value.lastIndexOf("#");
      if (hash <= 0 || hash === value.length - 1) continue;
      const module = value.slice(0, hash).replace(/^\.\//, "");
      if (module.length === 0) continue;
      const specifier = `${name}/${module}`;
      const previous = seen.get(adapter);
      if (previous !== undefined && previous !== specifier) throw new Error(`The adapter type "${adapter}" is declared by both ${previous} and ${specifier}`);
      seen.set(adapter, specifier);
      found.push({ adapter, specifier, exported: value.slice(hash + 1) });
    }
  }
  return found.sort((a, b) => (a.adapter < b.adapter ? -1 : a.adapter > b.adapter ? 1 : 0));
};

/** The tags a `tags.json` value holds, or null when it is not one. */
const tagTable = (value: unknown): RawTagTable | null => {
  if (!isRecord(value)) return null;
  const table: RawTagTable = {};
  for (const [tag, entry] of Object.entries(value)) {
    if (!isRecord(entry)) return null;
    const module = entry["module"];
    const style = entry["style"] ?? null;
    const base = entry["extends"] ?? null;
    const uses = entry["uses"] ?? [];
    const loads = entry["loads"] ?? [];
    if (typeof module !== "string") return null;
    if (style !== null && typeof style !== "string") return null;
    if (base !== null && typeof base !== "string") return null;
    if (!Array.isArray(uses) || !Array.isArray(loads)) return null;
    const names: string[] = [];
    for (const use of uses) {
      if (typeof use !== "string") return null;
      names.push(use);
    }
    const later: string[] = [];
    for (const load of loads) {
      if (typeof load !== "string") return null;
      later.push(load);
    }
    table[tag] = { module, style, extends: base, uses: names, loads: later };
  }
  return table;
};

/** The packages the project declares whose package.json names a tags file under `light.tags`, sorted by name. */
const tagPackages = (project: string): Array<{ name: string; table: RawTagTable }> => {
  const require = createRequire(join(project, "package.json"));
  const found: Array<{ name: string; table: RawTagTable }> = [];
  for (const name of dependencyNames(project)) {
    const path = packageJsonOf(require, name);
    if (path === null) continue;
    const pkg = readJson(path);
    if (!isRecord(pkg) || !isRecord(pkg["light"])) continue;
    const tags = pkg["light"]["tags"];
    if (typeof tags !== "string") continue;
    const table = tagTable(readJson(join(dirname(path), tags)));
    if (table !== null) found.push({ name, table });
  }
  return found;
};

/** Every declared package's tags, each naming the package it comes from; a tag two packages define is an error. */
const tableFor = (project: string): TagTable | null => {
  const table: TagTable = {};
  let found = false;
  for (const pkg of tagPackages(project)) {
    found = true;
    for (const [tag, entry] of Object.entries(pkg.table)) {
      const existing = table[tag];
      if (existing !== undefined) throw new Error(`The tag "${tag}" is defined by both ${existing.package} and ${pkg.name}`);
      table[tag] = { ...entry, package: pkg.name };
    }
  }
  return found ? table : null;
};

/** The project's `src/` TypeScript and JavaScript files, skipping declarations and tests. */
const sources = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") files.push(...sources(path));
    } else if ((entry.name.endsWith(".ts") || entry.name.endsWith(".js")) && !entry.name.endsWith(".d.ts") && !entry.name.includes(".test.")) files.push(path);
  }
  return files.sort();
};

/** The app's own sources and the ones in each `extensionDirs` folder, recursively, tests left out. */
const appSources = (source: AppSource): string[] => [...new Set([...sources(source.src), ...source.extensionDirs.flatMap((dir) => sources(dir))])];

/** The tags the app's sources write, among the table's. */
const writtenTags = (files: readonly string[], table: TagTable): string[] => {
  const found = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(WRITTEN)) {
      const tag = match[1];
      if (tag !== undefined && Object.prototype.hasOwnProperty.call(table, tag)) found.add(tag);
    }
  }
  return [...found];
};

/** Every tag of a package whose extension is part of the manifest, whether or not the app's sources write it. */
const extensionTags = (project: string, table: TagTable, dev: boolean, extensionKey: string): string[] => {
  const active = new Set(
    extensionPackages(project, extensionKey)
      .filter((entry) => dev || !entry.devOnly)
      .map((entry) => entry.name),
  );
  return Object.entries(table)
    .filter(([, entry]) => active.has(entry.package))
    .map(([tag]) => tag)
    .sort();
};

/** The tags needed: the ones written, their bases and the tags they write, and so on. */
const neededTags = (start: readonly string[], table: TagTable): Set<string> => {
  const needed = new Set<string>();
  const add = (tag: string): void => {
    if (needed.has(tag)) return;
    const entry = table[tag];
    if (entry === undefined) return;
    needed.add(tag);
    if (entry.extends !== null) add(entry.extends);
    for (const use of entry.uses) add(use);
  };
  for (const tag of start) add(tag);
  return needed;
};

const dependenciesOf = (entry: TagEntry): string[] => (entry.extends === null ? entry.uses : [entry.extends, ...entry.uses]);

/** The tag modules' source files, resolved from the project; a module that does not resolve is left out. */
const componentSources = (project: string, tags: ReadonlySet<string>, table: TagTable): string[] => {
  const require = createRequire(join(project, "package.json"));
  const files: string[] = [];
  for (const tag of [...tags].sort()) {
    const entry = table[tag];
    if (entry === undefined) continue;
    try {
      const file = require.resolve(`${entry.package}/${entry.module}`);
      if (!files.includes(file)) files.push(file);
    } catch {
      continue;
    }
  }
  return files;
};

const FRONTMATTER_ICON = /^icon\s*:\s*["']?([a-z][a-z0-9-]*)["']?\s*$/gm;

/** The `content/` Markdown files, whose frontmatter may name an icon (`icon: zap`). */
const markdown = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...markdown(path));
    else if (entry.name.endsWith(".md")) files.push(path);
  }
  return files.sort();
};

/** A Markdown file's frontmatter icons, as the scanner reads a data field. */
const frontmatterIcons = (text: string): string => {
  const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
  if (end < 0) return "";
  return [...text.slice(0, end).matchAll(FRONTMATTER_ICON)].map((match) => `icon: "${match[1] ?? ""}"`).join("\n");
};

/** Every icon the app's own sources and the component modules it uses name; the project's `content/` belongs to its own app. */
const RELATIVE_IMPORT = /(?:import|export)[^"'`]*?from\s*["'](\.{1,2}\/[^"']+)["']|import\s*\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)|import\s*["'](\.{1,2}\/[^"']+)["']/g;

/** The folder of the package `file` belongs to: the nearest folder above it holding a `package.json`. */
const packageRootOf = (file: string): string => {
  let dir = dirname(file);
  while (!existsSync(join(dir, "package.json"))) {
    const parent = dirname(dir);
    if (parent === dir) return dirname(file);
    dir = parent;
  }
  return dir;
};

/** A relative specifier from `file` as the file it names: as written, or with `.js`/`.ts` swapped or added; null when none exists. */
const resolveRelative = (file: string, specifier: string): string | null => {
  const base = join(dirname(file), specifier);
  const candidates = [base, base.replace(/\.js$/, ".ts"), base.replace(/\.ts$/, ".js"), `${base}.js`, `${base}.ts`];
  for (const candidate of candidates) if (existsSync(candidate) && !candidate.endsWith("/")) return candidate;
  return null;
};

/** `files` and every module they import by a relative path, transitively, never leaving each file's own package. */
const packageClosure = (files: readonly string[]): string[] => {
  const seen = new Set<string>();
  const queue = [...files];
  while (queue.length > 0) {
    const file = queue.shift();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    const root = packageRootOf(file);
    for (const match of readFileSync(file, "utf8").matchAll(RELATIVE_IMPORT)) {
      const specifier = match[1] ?? match[2] ?? match[3];
      if (specifier === undefined) continue;
      const target = resolveRelative(file, specifier);
      if (target !== null && !seen.has(target) && relative(root, target).split("/")[0] !== ".." && /\.(js|ts)$/.test(target)) queue.push(target);
    }
  }
  return [...seen];
};

/** The module files of the running extensions of `source`'s key: what their routes, slots and fills name. */
const extensionModules = (project: string, source: AppSource, dev: boolean): string[] => {
  const require = createRequire(join(project, "package.json"));
  const files: string[] = [];
  for (const entry of extensionPackages(project, source.extensionKey)) {
    if (!dev && entry.devOnly) continue;
    try {
      files.push(require.resolve(entry.specifier));
    } catch {
      continue;
    }
  }
  return files;
};

const iconScans = (project: string, source: AppSource, tags: ReadonlySet<string>, table: TagTable, dev: boolean): ScannedIcons[] => {
  const packaged = packageClosure([...componentSources(project, tags, table), ...extensionModules(project, source, dev)]);
  const files = [...appSources(source), ...packaged];
  const content = isProjectApp(project, source)
    ? markdown(join(project, "content")).map((file) => scanIcons(frontmatterIcons(readFileSync(file, "utf8"))))
    : [];
  return [...files.map((file) => scanIcons(readFileSync(file, "utf8"))), ...content];
};

interface IconMaskModule {
  iconMaskCSS(icons: Array<{ name: string; entry: IconEntry }>, options?: { solid?: Set<string>; bold?: Set<string> }): string;
  iconSizeCSS(sizes: Iterable<number | string>): string;
}

/** The `.light/icons.css` source for the names found and the app's own icons, or null when there is nothing to draw or the mask module does not resolve. */
const iconsSource = (project: string, scans: readonly ScannedIcons[], set: string, from?: string): string | null => {
  const names = new Set<string>();
  const solid = new Set<string>();
  const bold = new Set<string>();
  const sizes = new Set<string>();
  const own = ownIcons(project);
  const ownByName = new Map(own.map((item) => [item.name, item.entry]));
  for (const scan of scans) {
    for (const name of scan.names) names.add(name);
    for (const name of scan.solid) solid.add(name);
    for (const name of scan.bold) bold.add(name);
    for (const size of scan.sizes) sizes.add(size);
  }
  for (const name of ownByName.keys()) names.add(name);
  if (names.size === 0) return null;
  const collection = collectionOf(project, set, from);
  const icons: Array<{ name: string; entry: IconEntry }> = [];
  for (const name of [...names].sort()) {
    const appEntry = ownByName.get(name);
    if (appEntry !== undefined) {
      icons.push({ name, entry: appEntry });
      continue;
    }
    const entry = collection === null ? null : icon(collection, name);
    if (entry !== null) icons.push({ name, entry });
  }
  if (icons.length === 0) return null;
  let mask: IconMaskModule;
  try {
    mask = createRequire(join(project, "package.json"))("@lightstart/components/display/icon-mask.js") as IconMaskModule;
  } catch {
    return null;
  }
  const css = `${mask.iconMaskCSS(icons, { solid, bold })}${mask.iconSizeCSS(sizes)}`;
  return css.length > 0 ? css : null;
};

/** Every base and used tag before the tag that needs it; ties by tag. */
const inOrder = (wanted: ReadonlySet<string>, table: TagTable): string[] => {
  const ordered: string[] = [];
  const done = new Set<string>();
  while (done.size < wanted.size) {
    const ready = [...wanted]
      .filter((tag) => {
        if (done.has(tag)) return false;
        const entry = table[tag];
        return entry === undefined || dependenciesOf(entry).every((dependency) => !wanted.has(dependency) || done.has(dependency));
      })
      .sort();
    const next = ready[0];
    if (next === undefined) throw new Error(`The component tags need each other in a cycle: ${[...wanted].filter((tag) => !done.has(tag)).sort().join(" → ")}`);
    done.add(next);
    ordered.push(next);
  }
  return ordered;
};

/** `lc-app-shell` as the identifier its import is named. */
const identifier = (tag: string): string =>
  tag
    .split("-")
    .map((part, index) => (index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("");

const moduleSource = (order: readonly string[], onDemand: readonly string[], table: TagTable): string => {
  const lines = [`import { defineTag } from "@lightstart/app/web/tags${sourceExtension()}";`];
  for (const tag of order) {
    const entry = table[tag];
    if (entry !== undefined) lines.push(`import ${identifier(tag)} from "${entry.package}/${entry.module}";`);
  }
  if (onDemand.length > 0) lines.push('import { configureOnDemand } from "@lightstart/components/utils/on-demand.js";');
  lines.push("");
  for (const tag of order) lines.push(`defineTag(${JSON.stringify(tag)}, ${identifier(tag)});`);
  if (onDemand.length > 0) {
    // The on-demand helper is @lightstart/components': one branch per tag, each import typed on its own.
    lines.push("", "configureOnDemand((tag) => {");
    for (const tag of onDemand) {
      const entry = table[tag];
      if (entry !== undefined) lines.push(`  if (tag === ${JSON.stringify(tag)}) return import("${entry.package}/${entry.module}").then((module) => defineTag(${JSON.stringify(tag)}, module.default));`);
    }
    lines.push("  return Promise.resolve();", "});");
  }
  lines.push("");
  return lines.join("\n");
};

/** The project's `node_modules` as a stylesheet in `dir` imports it: `../node_modules` from `.light/`, `../../node_modules` from `.light/<app>/`. */
const modulesFrom = (project: string, dir: string): string => relative(dir, join(project, "node_modules")).split("\\").join("/");

const styleSource = (order: readonly string[], table: TagTable, icons: boolean, modules: string): string => {
  const lines = ["@layer light, light-components;", `@import "${modules}/@lightstart/light/theme/theme.css";`];
  if (icons) lines.push('@import "./icons.css" layer(light-components);');
  for (const tag of order) {
    const entry = table[tag];
    if (entry !== undefined && entry.style !== null) lines.push(`@import "${modules}/${entry.package}/${entry.style}" layer(light-components);`);
  }
  lines.push("");
  return lines.join("\n");
};

const remove = (path: string): boolean => {
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  return true;
};

/** The app's optional PWA config in `src`, `pwa.ts` or `.js`; null when it has none, an error naming both when it has both. */
const pwaPathOf = (src: string): string | null => {
  const ts = join(src, "pwa.ts");
  const js = join(src, "pwa.js");
  const hasTs = existsSync(ts);
  const hasJs = existsSync(js);
  if (hasTs && hasJs) throw new Error(`The app has both src/pwa.ts and src/pwa.js; keep one of them`);
  if (hasTs) return ts;
  if (hasJs) return js;
  return null;
};

/** Write the components files the project needs, remove them when it needs none. */
const writeComponents = (project: string, dir: string, helpers: GenerationHelpers): HostPrepared => {
  const extension = helpers.extension;
  const modulePath = join(dir, `components${extension}`);
  const stylePath = join(dir, "components.css");
  const iconPath = join(dir, "icons.css");
  const table = tableFor(project);
  const written = table === null ? [] : writtenTags(appSources(helpers.source), table);
  const routed = table === null ? [] : extensionTags(project, table, helpers.dev, helpers.source.extensionKey);
  const wanted = table === null ? new Set<string>() : neededTags([...written, ...routed], table);
  if (table === null || wanted.size === 0) {
    const found = remove(modulePath);
    const style = remove(stylePath);
    const icons = remove(iconPath);
    return { changed: found || style || icons, imports: [] };
  }
  const order = inOrder(wanted, table);
  const later = new Set<string>();
  for (const tag of wanted) for (const load of table[tag]?.loads ?? []) if (!wanted.has(load)) later.add(load);
  const onDemand = [...later].sort();
  const styled = new Set([...wanted, ...later]);
  const icons = iconsSource(project, iconScans(project, helpers.source, styled, table, helpers.dev), helpers.info.icons, isProjectApp(project, helpers.source) ? undefined : helpers.source.src);
  const iconChanged = icons === null ? remove(iconPath) : helpers.writeWhenChanged(iconPath, icons);
  const moduleChanged = helpers.writeWhenChanged(modulePath, moduleSource(order, onDemand, table));
  const styleChanged = helpers.writeWhenChanged(stylePath, styleSource(inOrder(styled, table), table, icons !== null, modulesFrom(project, dir)));
  return { changed: moduleChanged || styleChanged || iconChanged, imports: [`./components${extension}`] };
};

/** The package tags the app's sources write and its running extensions bring, with those they use and load: the modules the generation defines. */
const usedTags = (project: string, src: string, table: TagTable | null, dev: boolean, extensionKey: string): Set<string> => {
  if (table === null) return new Set();
  const wanted = neededTags([...writtenTags(sources(src), table), ...extensionTags(project, table, dev, extensionKey)], table);
  for (const tag of [...wanted]) for (const load of table[tag]?.loads ?? []) wanted.add(load);
  return wanted;
};

/** Write the sync install the manifest imports before the views, remove it when no source declares a sync: the app's own, a used package tag's module, or a running extension's. */
const writeSync = (project: string, dir: string, helpers: GenerationHelpers): HostPrepared => {
  const extension = helpers.extension;
  const path = join(dir, `sync${extension}`);
  const table = tableFor(project);
  let sync = false;
  let binder = false;
  for (const file of [...sources(helpers.source.src), ...(table === null ? [] : componentSources(project, usedTags(project, helpers.source.src, table, helpers.dev, helpers.source.extensionKey), table))]) {
    const scan = scanSync(readFileSync(file, "utf8"));
    sync = sync || scan.sync;
    binder = binder || scan.binder;
  }
  if (!sync) return { changed: remove(path), imports: [] };
  const lines = ['import View from "@lightstart/light";', 'import { syncPlugin } from "@lightstart/light/controller/view";'];
  if (binder) {
    lines.push('import { registerSyncBinder } from "@lightstart/light/controller";');
    lines.push('import { modelBinder } from "@lightstart/light/model/binder";');
  }
  lines.push("", "View.use(syncPlugin);");
  if (binder) lines.push("registerSyncBinder(modelBinder);");
  lines.push("");
  return { changed: helpers.writeWhenChanged(path, lines.join("\n")), imports: [`./sync${extension}`] };
};

const generation: HostGeneration = {
  rootView: false,
  async prepare(project, dir, helpers) {
    const sync = writeSync(project, dir, helpers);
    const components = writeComponents(project, dir, helpers);
    return { changed: sync.changed || components.changed, imports: [...sync.imports, ...components.imports] };
  },
  async write(project, dir, main, helpers) {
    const src = helpers.source.src;
    const from = dirname(dir);
    const pwaPath = pwaPathOf(src);
    if (pwaPath !== null && !dependencyNames(project).includes("@lightstart/pwa")) throw new Error(`The app has src/${pwaPath.slice(src.length + 1)} but does not declare @lightstart/pwa; add it to package.json`);
    const workerPath = join(dir, "worker.js");
    const adapterTypes = projectAdapterTypes(project, helpers.info);
    const adapterLines = adapterTypes.map((entry, index) => `import { ${entry.exported} as ProjectAdapter${String(index)} } from ${JSON.stringify(entry.specifier)};`);
    const adapterExpressions = adapterTypes.map((_entry, index) => `new ProjectAdapter${String(index)}()`);
    let changed = false;
    if (helpers.worker) {
      const models = helpers.flatFiles(join(src, "models"));
      const ownWorker = workerPathIn(src);
      const lines = ['import { serveModels } from "@lightstart/app/web/worker-entry";', `import app from "${helpers.specifierFor(from, join(src, `app${helpers.extension}`))}";`];
      models.forEach((file, index) => lines.push(`import model${String(index)} from "${helpers.specifierFor(from, file)}";`));
      if (ownWorker !== null) lines.push(`import worker from "${helpers.specifierFor(from, ownWorker)}";`);
      if (helpers.info.indexeddb) lines.push(`import { IndexedDBAdapterType } from "@lightstart/app/web/indexeddb${sourceExtension()}";`);
      const storeImports: string[] = [];
      if (helpers.info.indexeddb) storeImports.push("MemoryAdapterType");
      if (adapterTypes.length > 0) storeImports.push("registerAdapterType");
      if (storeImports.length > 0) lines.push(`import { ${storeImports.join(", ")} } from "@lightstart/app/stores${sourceExtension()}";`);
      if (adapterTypes.length > 0) lines.push(...adapterLines);
      lines.push("");
      for (const expression of adapterExpressions) lines.push(`registerAdapterType(${expression});`);
      if (adapterTypes.length > 0) lines.push("");
      lines.push("serveModels({");
      lines.push("  app,");
      lines.push("  models: {");
      models.forEach((file, index) => lines.push(`    ${JSON.stringify(helpers.nameOf(file))}: model${String(index)},`));
      lines.push("  },");
      if (ownWorker !== null) lines.push("  worker,");
      if (helpers.info.indexeddb) {
        lines.push("  adapters: [new IndexedDBAdapterType(), new MemoryAdapterType()],");
        lines.push('  defaultAdapter: "indexeddb",');
      }
      lines.push("});", "");
      changed = helpers.writeWhenChanged(workerPath, lines.join("\n"));
    } else {
      changed = remove(workerPath);
    }
    const featureImports: string[] = [];
    const options: string[] = [];
    const entryLines: string[] = [];
    if (helpers.info.themeFallback) {
      featureImports.push('import { loadPreset } from "@lightstart/light/theme/presets.js";');
      entryLines.push(
        'const appTheme = manifest.app.theme;',
        'const themePreset = typeof appTheme === "object" && appTheme !== null ? appTheme : ((await loadPreset(typeof appTheme === "string" ? appTheme : "default")) ?? undefined);',
      );
      options.push("preset: themePreset,");
    } else if (helpers.info.theme !== null) {
      featureImports.push(`import themePreset from "@lightstart/light/theme/themes/${helpers.info.theme}.js";`);
      options.push("preset: themePreset,");
    }
    if (!helpers.worker) {
      const expressions: string[] = [];
      if (helpers.info.indexeddb) {
        featureImports.push(`import { IndexedDBAdapterType } from "@lightstart/app/web/indexeddb${sourceExtension()}";`);
        expressions.push("new IndexedDBAdapterType()");
      }
      featureImports.push(...adapterLines);
      expressions.push(...adapterExpressions);
      if (expressions.length > 0) options.push(`adapters: [${expressions.join(", ")}],`);
    }
    if (helpers.worker) {
      featureImports.push(`import { WorkerStores } from "@lightstart/app/web/worker${sourceExtension()}";`);
      const spawn = '() => new Worker(new URL("./worker.js", import.meta.url), { type: "module" })';
      const connect = connectPathIn(src);
      if (connect === null) options.push(`stores: new WorkerStores(${spawn}),`);
      else {
        featureImports.push(`import connect from "${helpers.specifierFor(from, connect)}";`);
        options.push(`stores: new WorkerStores(() => connect(${spawn})),`);
      }
    } else {
      featureImports.push(`import { LocalStores } from "@lightstart/app/web/local${sourceExtension()}";`);
      options.push("stores: new LocalStores(),");
    }
    if (helpers.info.transitions) {
      featureImports.push(`import { Transitions } from "@lightstart/app/web/transitions${sourceExtension()}";`);
      options.push("transitions: new Transitions(),");
    }
    if (helpers.info.utilities) {
      featureImports.push(`import { Utilities } from "@lightstart/app/web/utilities${sourceExtension()}";`);
      options.push("utilities: new Utilities(),");
    }
    if (helpers.info.args) {
      featureImports.push(`import { queryArgs } from "@lightstart/app/web/args${sourceExtension()}";`);
      options.push("args: queryArgs,");
    }
    const lines = ['import { start } from "@lightstart/app/web";', `import manifest from "./app${helpers.extension}";`];
    if (pwaPath !== null) {
      lines.push(`import pwaConfig from "${helpers.specifierFor(from, pwaPath)}";`);
      lines.push('import { registerPwa } from "@lightstart/pwa/page";');
    }
    lines.push(...featureImports, "");
    lines.push(...entryLines);
    if (options.length === 0) lines.push("await start(manifest);");
    else {
      lines.push("await start(manifest, {");
      for (const option of options) lines.push(`  ${option}`);
      lines.push("});");
    }
    if (pwaPath !== null) lines.push(`registerPwa(pwaConfig, { base: ${JSON.stringify(helpers.info.base)} });`);
    lines.push("");
    return { changed: helpers.writeWhenChanged(main, lines.join("\n")) || changed, classes: null, modes: [] };
  },
};

export default generation;
