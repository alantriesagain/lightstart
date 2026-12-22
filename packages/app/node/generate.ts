/**
 * @file The generation behind `light app`, `light serve`, `light build` and
 * `light test`: read `src/app.ts` or `src/app.js` and the project's folders,
 * and write `.light/app.ts` (or `.js`) with a static import of every model,
 * controller, view and the routes, plus its manifest, the same for every host;
 * the host's own generation (`@lightstart/app/<host>/generate.ts`) writes
 * `.light/main.ts` (or `.js`) with its start, and any files of its own.
 * The output is sorted (the controllers in the order they start: after the
 * controllers they import) and written only when it changed. A folder with no
 * `src/app.ts` or `src/app.js` is left alone.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { normalizeBasePath } from "@lightstart/router/url";
import themePresets from "@lightstart/light/theme/presets.js";
import { appBase } from "../base.ts";
import { sourceExtension } from "./source.ts";

/**
 * One app the generation reads and the folder it writes: a project's own
 * `src/` into `.light/`, or a separate app's sources into `.light/<name>/`.
 */
export interface AppSource {
  /** The absolute folder holding the app's `app.ts`/`app.js`, routes, models, controllers, views, extensions, seeds and locales. */
  src: string;
  /** The absolute folder the generated files are written to. */
  out: string;
  /** The `light` key a dependency's extension is read from. */
  extensionKey: string;
  /** Absolute folders whose top-level files are extensions of this app, beside `<src>/extensions/`. */
  extensionDirs: string[];
}

/** What one generation found and wrote. */
export interface Generated {
  /** The folder the generation wrote: `.light`, or `.light/<name>` for a separate app. */
  dir: string;
  /** The app's absolute source path. */
  app: string;
  /** The manifest path. */
  manifest: string;
  /** The entry path. */
  main: string;
  /** The baked class table path, for a terminal host; null on the web. */
  classes: string | null;
  /** The host the entry starts. */
  host: string;
  /** The language the generated files are written in. */
  extension: ".ts" | ".js";
  models: string[];
  seeds: string[];
  controllers: string[];
  views: string[];
  modes: string[];
  routes: boolean;
  /** Whether a file was written; false when every file already held this content. */
  changed: boolean;
}

/** What a host's generation reaches of the core's: the folder listing, the specifiers, the names and the writes. */
export interface GenerationHelpers {
  /** The language the generated files are written in. */
  readonly extension: ".ts" | ".js";
  /** Whether the app declares `worker: true`, so the host writes its worker entry. */
  readonly worker: boolean;
  /** Whether this generation includes dev-only parts (`src/seed.dev`, a package's dev-only extension). */
  readonly dev: boolean;
  /** The app's choices the host's part of the generation reads. */
  readonly info: AppInfo;
  /** The app's source folder, output folder and extension key. */
  readonly source: AppSource;
  flatFiles(dir: string): string[];
  specifierFor(from: string, to: string): string;
  nameOf(file: string): string;
  writeWhenChanged(path: string, content: string): boolean;
}

/** What a host's generation wrote: whether a file changed, its baked class table (the terminal's), and the run modes it found. */
export interface HostWritten {
  changed: boolean;
  classes: string | null;
  modes: string[];
}

/** What a host's files for `.light/app.ts` wrote: whether a file changed, and the side-effect imports the manifest adds before the views. */
export interface HostPrepared {
  changed: boolean;
  imports: readonly string[];
}

/** A host's part of the generation: `@lightstart/app/<host>/generate.ts`'s default export. */
export interface HostGeneration {
  /** Whether the manifest carries the root view's class (`rootView`), for a host that makes it. */
  readonly rootView: boolean;
  /** Write the host's files `.light/app.ts` imports, and answer those side-effect imports, before the manifest is written. */
  prepare?(project: string, dir: string, helpers: GenerationHelpers): Promise<HostPrepared>;
  /** Write `.light/main.ts` (`main`) and the host's own files into `dir`. */
  write(project: string, dir: string, main: string, helpers: GenerationHelpers): Promise<HostWritten>;
}

const flatFiles = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".js"))
    .filter((name) => !name.endsWith(".d.ts") && !name.includes(".test."))
    .sort()
    .map((name) => join(dir, name));
};

const nameOf = (file: string): string => basename(file).replace(/\.(ts|js)$/, "");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

const remove = (path: string): boolean => {
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  return true;
};

const IMPORT = /^\s*(import|export)\s+(type\s+)?(?:[^"';]*?\sfrom\s*)?["']([^"']+)["']/gm;

/** The controller files `file` imports for their values (an `import type` is not one), among `known`. */
const importedControllers = (file: string, known: ReadonlySet<string>): string[] => {
  const found: string[] = [];
  for (const match of readFileSync(file, "utf8").matchAll(IMPORT)) {
    const specifier = match[3] ?? "";
    if (match[2] !== undefined || !specifier.startsWith(".")) continue;
    const target = resolve(dirname(file), specifier);
    const hit = [target, `${target}.ts`, `${target}.js`].find((candidate) => known.has(candidate));
    if (hit !== undefined && hit !== file && !found.includes(hit)) found.push(hit);
  }
  return found;
};

/**
 * The controllers in the order they start: a controller after every
 * controller it imports, and otherwise by name. A cycle is an error naming it.
 */
const inStartOrder = (controllers: string[]): string[] => {
  const known = new Set(controllers);
  const ordered: string[] = [];
  const visiting: string[] = [];
  const visit = (file: string): void => {
    if (ordered.includes(file)) return;
    const at = visiting.indexOf(file);
    if (at >= 0) {
      const cycle = [...visiting.slice(at), file].map(nameOf).join(" → ");
      throw new Error(`The controllers import each other in a cycle: ${cycle}`);
    }
    visiting.push(file);
    for (const dependency of importedControllers(file, known)) visit(dependency);
    visiting.pop();
    ordered.push(file);
  };
  for (const file of controllers) visit(file);
  return ordered;
};

const specifierFor = (from: string, to: string): string => `../${relative(from, to).split(sep).join("/")}`;

/** Whether `source` is the project's own app, which owns the project's `content/` and icons. */
export const isProjectApp = (project: string, source: AppSource): boolean => resolve(source.out) === join(resolve(project), ".light");

const writeWhenChanged = (path: string, content: string): boolean => {
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (before === content) return false;
  writeFileSync(path, content);
  return true;
};

/** What reading `src/app.ts` answers: the choices generation and the build's static files need. */
export interface AppInfo {
  host: string;
  root: string;
  locale: string;
  /** The languages the app ships; the default alone when it names no others. */
  locales: string[];
  /** The Iconify set the app's icons come from. */
  icons: string;
  /** The site's address without a trailing slash, or `undefined` when the app names none. */
  url: string | undefined;
  /** The path the app lives under, `""` at the root. */
  base: string;
  /** Whether the app runs its model layer in a worker. */
  worker: boolean;
  /** The theme preset name the app uses (`"default"` when it names none), or `null` when it gives a theme object. */
  theme: string | null;
  /** Whether the app module could not be read, so the entry keeps a loader that can load any preset by name. */
  themeFallback: boolean;
  /** Whether the entry imports the IndexedDB adapter type: a store names it literally or is a function, or a store leaves its adapter unsaid and the app has models. */
  indexeddb: boolean;
  /** The adapter type names the app's stores name literally, sorted. */
  adapterNames: string[];
  /** Whether any store's adapter is a function, so any adapter type may be needed. */
  adapterFunction: boolean;
  /** The names of the stores whose adapter is literally `content`. */
  contentStores: string[];
  /** Whether the app runs route changes inside a view transition. */
  transitions: boolean;
  /** Whether the app compiles the theme's utility classes. */
  utilities: boolean;
  /** Whether the app declares any arguments. */
  args: boolean;
  /** The names of the app's build profiles, sorted; empty when it declares none. */
  profiles: string[];
}

/** What `infoOf` reads besides the app module: whether the app has models, which decides if an unsaid adapter needs IndexedDB. */
export interface AppInfoOptions {
  /** Whether the app has any models; when absent, read from the sibling `models/` folder. */
  models?: boolean;
}

const themePresetNames = themePresets.map((preset) => preset.name);

/** The app's theme choice: a preset name, `null` for a theme object, an error when the name is unknown. */
const themeOf = (theme: unknown): string | null => {
  if (typeof theme === "object" && theme !== null) return null;
  if (theme === undefined) return "default";
  if (typeof theme !== "string") throw new Error("The app's theme must be a preset name or a theme object");
  if (!themePresetNames.includes(theme)) {
    const presets = themePresetNames.join(", ");
    throw new Error(`The app's theme "${theme}" is not a theme preset; the presets are ${presets || "none"}`);
  }
  return theme;
};

/** Read `src/app.ts` without its views: the app module imports only `@lightstart/app`. */
export const infoOf = async (app: string, options: AppInfoOptions = {}): Promise<AppInfo> => {
  let config: { host?: unknown; root?: unknown; locale?: unknown; locales?: unknown; icons?: unknown; url?: unknown; base?: unknown; worker?: unknown; stores?: unknown; transitions?: unknown; utilities?: unknown; args?: unknown; argsSchema?: unknown; profiles?: unknown; theme?: unknown } | undefined;
  try {
    const module = await import(`${pathToFileURL(app).href}?mtime=${String(Date.now())}`);
    config = (module as { default?: typeof config }).default;
  } catch {
    return { host: "web", root: "app-root", locale: "en", locales: ["en"], icons: "lucide", url: undefined, base: "", worker: false, theme: "default", themeFallback: true, indexeddb: false, adapterNames: [], adapterFunction: false, contentStores: [], transitions: false, utilities: false, args: false, profiles: [] };
  }
  const locale = config !== undefined && typeof config.locale === "string" && config.locale.length > 0 ? config.locale : "en";
  const declared = config !== undefined && Array.isArray(config.locales) ? config.locales.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
  const locales = declared.length > 0 ? declared : [locale];
  const worker = config !== undefined && config.worker === true;
  const hasModels = options.models ?? flatFiles(join(dirname(app), "models")).length > 0;
  let indexeddb = false;
  let unsaidAdapter = false;
  let adapterFunction = false;
  const adapterNames = new Set<string>();
  const contentStores: string[] = [];
  if (config !== undefined && isRecord(config.stores)) {
    for (const [store, value] of Object.entries(config.stores)) {
      if (!isRecord(value)) continue;
      const adapter = value["adapter"];
      if (typeof adapter === "function") {
        indexeddb = true;
        adapterFunction = true;
      } else if (adapter === "indexeddb") indexeddb = true;
      else if (adapter === undefined) unsaidAdapter = true;
      else if (typeof adapter === "string") {
        adapterNames.add(adapter);
        if (adapter === "content") contentStores.push(store);
      }
    }
  }
  if (unsaidAdapter && hasModels) indexeddb = true;
  return {
    host: config !== undefined && typeof config.host === "string" && config.host.length > 0 ? config.host : "web",
    root: config !== undefined && typeof config.root === "string" ? config.root : "app-root",
    locale,
    locales,
    icons: config !== undefined && typeof config.icons === "string" && config.icons.length > 0 ? config.icons : "lucide",
    url: config !== undefined && typeof config.url === "string" && config.url.length > 0 ? config.url.replace(/\/+$/, "") : undefined,
    base: appBase({ base: config !== undefined && typeof config.base === "string" ? config.base : undefined, url: config !== undefined && typeof config.url === "string" ? config.url : undefined }),
    worker,
    theme: themeOf(config?.theme),
    themeFallback: false,
    indexeddb,
    adapterNames: [...adapterNames].sort(),
    adapterFunction,
    contentStores: contentStores.sort(),
    transitions: config !== undefined && config.transitions === true,
    utilities: config !== undefined && config.utilities === true,
    args: config !== undefined && isRecord(config.argsSchema ?? config.args) && Object.keys(config.argsSchema ?? config.args ?? {}).length > 0,
    profiles: config !== undefined && isRecord(config.profiles) ? Object.keys(config.profiles).sort() : [],
  };
};

/** Read `src/routes.ts` without its views: a route's view is a tag, not an import. */
export const routesOf = async (routes: string): Promise<Record<string, unknown> | null> => {
  try {
    const module = await import(`${pathToFileURL(routes).href}?mtime=${String(Date.now())}`);
    const config = (module as { default?: unknown }).default;
    return isRecord(config) ? config : null;
  } catch {
    return null;
  }
};

const manifestSource = (source: AppSource, app: string, extension: ".ts" | ".js", models: string[], content: string | null, seeds: string[], controllers: string[], views: string[], routes: string | null, rootFile: string | null, appImports: readonly string[], extensions: readonly string[], profile: string | undefined, base: string | undefined): string => {
  const from = dirname(source.out);
  const lines: string[] = [];
  if (extension === ".ts") lines.push(`import type { AppManifest } from "@lightstart/app/manifest${sourceExtension()}";`);
  lines.push(`import app from "${specifierFor(from, app)}";`);
  for (const specifier of appImports) lines.push(`import ${JSON.stringify(specifier)};`);
  extensions.forEach((specifier, index) => lines.push(`import extension${String(index)} from ${JSON.stringify(specifier)};`));
  models.forEach((file, index) => lines.push(`import model${String(index)} from "${specifierFor(from, file)}";`));
  if (content !== null) lines.push(`import content from ${JSON.stringify(content)};`);
  seeds.forEach((file, index) => lines.push(`import seed${String(index)} from "${specifierFor(from, file)}";`));
  controllers.forEach((file, index) => lines.push(`import controller${String(index)} from "${specifierFor(from, file)}";`));
  if (routes !== null) lines.push(`import routes from "${specifierFor(from, routes)}";`);
  for (const file of views) {
    if (rootFile !== null && file === rootFile) lines.push(`import rootView from "${specifierFor(from, file)}";`);
    else lines.push(`import "${specifierFor(from, file)}";`);
  }

  lines.push("");
  if (base !== undefined) lines.push(`app.base = ${JSON.stringify(base)};`);
  lines.push(extension === ".ts" ? "const manifest: AppManifest = {" : "const manifest = {");
  lines.push("  app,");
  if (profile !== undefined) lines.push(`  profile: ${JSON.stringify(profile)},`);
  if (rootFile !== null) lines.push("  rootView,");
  if (extensions.length > 0) lines.push(`  extensions: [${extensions.map((_specifier, index) => `extension${String(index)}`).join(", ")}],`);
  if (models.length === 0) lines.push("  models: [],");
  else {
    lines.push("  models: [");
    models.forEach((file, index) => lines.push(`    { name: ${JSON.stringify(nameOf(file))}, model: model${String(index)} },`));
    lines.push("  ],");
  }
  if (seeds.length === 0 && content === null) lines.push("  seeds: [],");
  else {
    lines.push("  seeds: [");
    if (content !== null) lines.push("    content,");
    seeds.forEach((_file, index) => lines.push(`    seed${String(index)},`));
    lines.push("  ],");
  }
  if (controllers.length === 0) lines.push("  controllers: [],");
  else {
    lines.push("  controllers: [");
    controllers.forEach((file, index) => lines.push(`    { name: ${JSON.stringify(nameOf(file))}, controller: controller${String(index)} },`));
    lines.push("  ],");
  }
  lines.push(`  routes: ${routes === null ? "null" : "routes"},`);
  lines.push(`  views: [${views.map((file) => JSON.stringify(nameOf(file))).join(", ")}],`);
  lines.push("};");
  lines.push("");
  lines.push("export default manifest;");
  lines.push("");
  return lines.join("\n");
};

const rootFileOf = (views: string[], root: string): string => {
  const found = views.find((file) => nameOf(file) === root);
  if (found === undefined) throw new Error(`The app's root view is src/views/${root}.ts, and it is not there`);
  return found;
};

const declaresI18n = (project: string): boolean => {
  const pkg = readJson(join(project, "package.json"));
  if (!isRecord(pkg)) return false;
  for (const field of [pkg["dependencies"], pkg["devDependencies"]]) {
    if (isRecord(field) && Object.prototype.hasOwnProperty.call(field, "@lightstart/i18n")) return true;
  }
  return false;
};

/** Every dependency the project's manifest names, sorted. */
export const dependencyNames = (project: string): string[] => {
  const pkg = readJson(join(project, "package.json"));
  if (!isRecord(pkg)) return [];
  const names = new Set<string>();
  for (const field of [pkg["dependencies"], pkg["devDependencies"]]) {
    if (!isRecord(field)) continue;
    for (const name of Object.keys(field)) names.add(name);
  }
  return [...names].sort();
};

/** The path of a dependency's package.json, resolved from the project, or null when it does not resolve. */
export const packageJsonOf = (require: ReturnType<typeof createRequire>, name: string): string | null => {
  try {
    return require.resolve(`${name}/package.json`);
  } catch {
    // A package whose exports hide package.json is found from its entry.
  }
  try {
    let dir = dirname(require.resolve(name));
    while (true) {
      const candidate = join(dir, "package.json");
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  } catch {
    return null;
  }
};

interface PackageExtension {
  name: string;
  specifier: string;
  devOnly: boolean;
}

/** The dependencies whose package.json names a module under `light.<extensionKey>`, sorted by package name. */
export const extensionPackages = (project: string, extensionKey = "extension"): PackageExtension[] => {
  const require = createRequire(join(project, "package.json"));
  const found: Array<{ name: string; module: string; devOnly: boolean }> = [];
  for (const name of dependencyNames(project)) {
    const path = packageJsonOf(require, name);
    if (path === null) continue;
    const pkg = readJson(path);
    if (!isRecord(pkg) || !isRecord(pkg["light"])) continue;
    const light = pkg["light"];
    const extension = light[extensionKey];
    if (typeof extension !== "string") continue;
    const module = extension.replace(/^\.\//, "");
    if (module.length === 0) continue;
    found.push({ name, module, devOnly: light["devOnly"] === true });
  }
  return found
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((entry) => ({ name: entry.name, specifier: `${entry.name}/${entry.module}`, devOnly: entry.devOnly }));
};

/** Whether an app's own extension file is dev-only by its `.dev.ts` or `.dev.js` name. */
const devExtension = (file: string): boolean => nameOf(file).endsWith(".dev");

/** Whether a file is an admin tool's server module, a `<name>.server.ts` or `.js` sibling its page extension never imports. */
const serverExtension = (file: string): boolean => nameOf(file).endsWith(".server");

/** The extensions the manifest imports: the dependencies' modules under the app's extension key, then the app's own `extensions/` files, both sorted; a dev-only one only when `dev`. */
const extensionImports = (project: string, source: AppSource, helpers: Pick<GenerationHelpers, "specifierFor">, dev: boolean): string[] => [
  ...extensionPackages(project, source.extensionKey)
    .filter((entry) => dev || !entry.devOnly)
    .map((entry) => entry.specifier),
  ...flatFiles(join(source.src, "extensions"))
    .filter((file) => dev || !devExtension(file))
    .map((file) => helpers.specifierFor(dirname(source.out), file)),
  ...source.extensionDirs.flatMap((dir) =>
    flatFiles(dir)
      .filter((file) => !serverExtension(file) && (dev || !devExtension(file)))
      .map((file) => helpers.specifierFor(dirname(source.out), file)),
  ),
];

interface LocalePackage {
  name: string;
  languages: string[];
}

/** The dependencies whose package.json says `light.locales: true`, with the languages they ship, sorted by name. */
const localePackages = (project: string): LocalePackage[] => {
  const require = createRequire(join(project, "package.json"));
  const found: LocalePackage[] = [];
  for (const name of dependencyNames(project)) {
    const path = packageJsonOf(require, name);
    if (path === null) continue;
    const pkg = readJson(path);
    if (!isRecord(pkg) || !isRecord(pkg["light"]) || pkg["light"]["locales"] !== true) continue;
    const dir = join(dirname(path), "locales");
    if (!existsSync(dir)) continue;
    const languages = readdirSync(dir)
      .filter((file) => file.endsWith(".js"))
      .sort();
    if (languages.length > 0) found.push({ name, languages });
  }
  return found;
};

interface LocaleImport {
  language: string;
  alias: string;
}

/**
 * Write `.light/locales.ts`, which imports the language files of every package shipping
 * `light.locales: true` and the project's own `src/locales`, and gives them to
 * `configureI18n` (a package's words first, the project's over them, and a regional language
 * such as `pt-BR` over its base language's words, `pt`); remove it when the project does not
 * depend on `@lightstart/i18n`.
 */
const writeLocales = (project: string, source: AppSource, locale: string, helpers: GenerationHelpers): HostPrepared => {
  const extension = helpers.extension;
  const path = join(source.out, `locales${extension}`);
  if (!declaresI18n(project)) return { changed: remove(path), imports: [] };

  const imports: string[] = [];
  const fromPackages: LocaleImport[] = [];
  const fromProject: LocaleImport[] = [];
  let count = 0;
  for (const pkg of localePackages(project)) {
    for (const file of pkg.languages) {
      const alias = `locale${String(count)}`;
      count += 1;
      imports.push(`import ${alias} from ${JSON.stringify(`${pkg.name}/locales/${file}`)};`);
      fromPackages.push({ language: file.replace(/\.js$/, ""), alias });
    }
  }
  for (const file of flatFiles(join(source.src, "locales"))) {
    const alias = `locale${String(count)}`;
    count += 1;
    imports.push(`import ${alias} from ${JSON.stringify(helpers.specifierFor(dirname(source.out), file))};`);
    fromProject.push({ language: nameOf(file), alias });
  }

  const languages = [...new Set([...fromPackages.map((entry) => entry.language), ...fromProject.map((entry) => entry.language)])].sort();
  const dictionaryFor = (language: string): string => {
    const base = language.split("-")[0] ?? language;
    const of = (entries: LocaleImport[], wanted: string): string[] => entries.filter((entry) => entry.language === wanted).map((entry) => entry.alias);
    const regional = base !== language;
    const aliases = [
      ...(regional ? of(fromPackages, base) : []),
      ...of(fromPackages, language),
      ...(regional ? of(fromProject, base) : []),
      ...of(fromProject, language),
    ];
    let expression = "{}";
    for (const alias of aliases) expression = `merge(${expression}, ${alias})`;
    return expression;
  };

  const lines: string[] = ['import { applyLanguage, configureI18n, onLanguageSet } from "@lightstart/i18n";'];
  lines.push(`import { navigateLocale, onRouteLocale } from "@lightstart/app/run${sourceExtension()}";`);
  if (languages.length > 0 && extension === ".ts") lines.push('import type { TranslationTree } from "@lightstart/i18n";');
  if (languages.length > 0 && extension === ".js") lines.push('/** @import { TranslationTree } from "@lightstart/i18n" */');
  lines.push(...imports);
  if (languages.length > 0) {
    lines.push("");
    if (extension === ".ts") {
      lines.push('const isRecord = (value: unknown): value is TranslationTree => typeof value === "object" && value !== null && !Array.isArray(value);');
      lines.push("");
      lines.push("const merge = (base: TranslationTree, over: TranslationTree): TranslationTree => {");
      lines.push("  const merged: TranslationTree = {};");
    } else {
      lines.push("/** @param {unknown} value @returns {value is TranslationTree} */");
      lines.push('const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);');
      lines.push("");
      lines.push("/** @param {TranslationTree} base @param {TranslationTree} over @returns {TranslationTree} */");
      lines.push("const merge = (base, over) => {");
      lines.push("  /** @type {TranslationTree} */");
      lines.push("  const merged = {};");
    }
    lines.push("  for (const key of Object.keys(base)) merged[key] = base[key];");
    lines.push("  for (const key of Object.keys(over)) {");
    lines.push("    const before = merged[key];");
    lines.push("    const after = over[key];");
    lines.push("    merged[key] = isRecord(before) && isRecord(after) ? merge(before, after) : after;");
    lines.push("  }");
    lines.push("  return merged;");
    lines.push("};");
  }
  lines.push("");
  lines.push("configureI18n({");
  lines.push(`  locales: [${languages.map((language) => JSON.stringify(language)).join(", ")}],`);
  lines.push(`  defaultLocale: ${JSON.stringify(locale)},`);
  if (languages.length === 0) lines.push("  dictionaries: {},");
  else {
    lines.push("  dictionaries: {");
    for (const language of languages) {
      const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(language) ? language : JSON.stringify(language);
      lines.push(`    ${key}: ${dictionaryFor(language)},`);
    }
    lines.push("  },");
  }
  lines.push("});");
  lines.push("");
  lines.push("onRouteLocale((locale) => applyLanguage(locale));");
  lines.push("onLanguageSet((locale) => navigateLocale(locale));");
  lines.push("");
  return { changed: helpers.writeWhenChanged(path, lines.join("\n")), imports: [`./locales${extension}`] };
};

const declaresContent = (project: string): boolean =>
  dependencyNames(project).includes("@lightstart/content");

/** The `content/<model>` folders, sorted by model name. */
const contentFolders = (project: string): { name: string; dir: string }[] => {
  const root = join(project, "content");
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((name) => statSync(join(root, name)).isDirectory())
    .sort()
    .map((name) => ({ name, dir: join(root, name) }));
};

/**
 * Write `.light/content.ts` (or `.js`) as `{ <model>: [rows] }` from each
 * `content/<model>` folder, checked against that model's schema; remove it
 * when the project does not depend on `@lightstart/content` or has no folder.
 * A model whose store's adapter is `content` is left out: its rows are served
 * as built JSON files and read through the content store instead. A folder
 * naming a model the app does not have is an error naming both.
 */
const writeContent = async (project: string, source: AppSource, models: string[], extension: ".ts" | ".js", helpers: GenerationHelpers): Promise<{ changed: boolean; specifier: string | null }> => {
  const path = join(source.out, `content${extension}`);
  if (!isProjectApp(project, source)) return { changed: remove(path), specifier: null };
  if (!declaresContent(project)) return { changed: remove(path), specifier: null };
  const folders = contentFolders(project);
  if (folders.length === 0) return { changed: remove(path), specifier: null };

  const byName = new Map(models.map((file) => [nameOf(file), file]));
  const require = createRequire(join(project, "package.json"));
  let entry = "";
  try {
    entry = require.resolve(`@lightstart/content/collect${sourceExtension()}`);
  } catch {
    throw new Error(`The project depends on @lightstart/content, and "@lightstart/content/collect${sourceExtension()}" does not resolve`);
  }
  const module = await import(pathToFileURL(entry).href);
  const collect = (module as { collect?: (folder: string, options: { model?: unknown }) => Record<string, unknown>[] }).collect;
  if (collect === undefined) throw new Error(`@lightstart/content/collect${sourceExtension()} exports no collect`);

  const data: Record<string, unknown> = {};
  for (const folder of folders) {
    const file = byName.get(folder.name);
    if (file === undefined) {
      throw new Error(`The content folder "content/${folder.name}" names model "${folder.name}", and the app has no such model (its models are ${[...byName.keys()].sort().join(", ") || "none"})`);
    }
    const loaded = (await import(`${pathToFileURL(file).href}?mtime=${String(Date.now())}`)) as { default?: { schema?: unknown } };
    const schema = loaded.default?.schema;
    const store = isRecord(schema) && typeof schema["$store"] === "string" ? schema["$store"] : "main";
    if (helpers.info.contentStores.includes(store)) continue;
    data[folder.name] = collect(folder.dir, { model: schema });
  }
  if (Object.keys(data).length === 0) return { changed: remove(path), specifier: null };

  const body = `const content = ${JSON.stringify(data, null, 2)};\n\nexport default content;\n`;
  return { changed: helpers.writeWhenChanged(path, body), specifier: `./content${extension}` };
};

/** The generation of host `host` (`@lightstart/app/<host>/generate.ts`); an error naming it when there is none. */
const hostGeneration = async (host: string): Promise<HostGeneration> => {
  if (!/^[a-z][a-z0-9-]*$/.test(host)) throw new Error(`The app's host "${host}" is not a host's name (web, tui)`);
  let module: unknown;
  try {
    module = await import(`../${host}/generate${sourceExtension()}`);
  } catch {
    throw new Error(`The app's host "${host}" has no generation: @lightstart/app/${host}/generate${sourceExtension()} is not there`);
  }
  const part = (module as { default?: HostGeneration }).default;
  if (part === undefined) throw new Error(`@lightstart/app/${host}/generate${sourceExtension()} default-exports no host generation`);
  return part;
};

/** The app's source path and language in `src`; null when there is none, an error when both are there. */
const appIn = (src: string): { path: string; extension: ".ts" | ".js" } | null => {
  const ts = join(src, "app.ts");
  const js = join(src, "app.js");
  const hasTs = existsSync(ts);
  const hasJs = existsSync(js);
  if (hasTs && hasJs) throw new Error(`The app has both src/app.ts and src/app.js; keep one of them`);
  if (hasJs) return { path: js, extension: ".js" };
  if (hasTs) return { path: ts, extension: ".ts" };
  return null;
};

/** The app's source path and language; null when there is none, an error when both are there. */
export const appOf = (project: string): { path: string; extension: ".ts" | ".js" } | null => appIn(join(project, "src"));

/** The app's seed files in `src`, `seed` always and `seed.dev` when `dev`; each in the app's language. */
const seedFiles = (src: string, extension: ".ts" | ".js", dev: boolean): string[] => {
  const names = dev ? ["seed", "seed.dev"] : ["seed"];
  return names.map((name) => join(src, `${name}${extension}`)).filter((path) => existsSync(path));
};

/** The app's optional worker module in `src`, `.ts` or `.js`; null when it has none, an error naming both when it has both. */
export const workerPathIn = (src: string): string | null => {
  const ts = join(src, "worker.ts");
  const js = join(src, "worker.js");
  const hasTs = existsSync(ts);
  const hasJs = existsSync(js);
  if (hasTs && hasJs) throw new Error(`The app has both src/worker.ts and src/worker.js; keep one of them`);
  if (hasTs) return ts;
  if (hasJs) return js;
  return null;
};

/** The app's optional connect module in `src`, `.ts` or `.js`: what a worker app's stores connect to; null when it has none, an error naming both when it has both. */
export const connectPathIn = (src: string): string | null => {
  const ts = join(src, "connect.ts");
  const js = join(src, "connect.js");
  const hasTs = existsSync(ts);
  const hasJs = existsSync(js);
  if (hasTs && hasJs) throw new Error(`The app has both src/connect.ts and src/connect.js; keep one of them`);
  if (hasTs) return ts;
  if (hasJs) return js;
  return null;
};

/** The project's optional worker module, `.ts` or `.js`; null when it has none, an error naming both when it has both. */
export const workerPathOf = (project: string): string | null => workerPathIn(join(project, "src"));

/** The app's routes module in `src`, `.ts` or `.js`; null when it has none. */
const routesPathIn = (src: string): string | null => {
  const ts = join(src, "routes.ts");
  if (existsSync(ts)) return ts;
  const js = join(src, "routes.js");
  return existsSync(js) ? js : null;
};

/** The project's routes module, `.ts` or `.js`; null when it has none. */
export const routesPathOf = (project: string): string | null => routesPathIn(join(project, "src"));

/** What a generation reads: `dev` includes `src/seed.dev` (a release build passes false). */
export interface GenerateOptions {
  /** Whether to read `src/seed.dev` (or `.js`); `true` when absent. */
  dev?: boolean;
  /** The named profile (`defineApp({ profiles })`) the manifest carries; none when absent. */
  profile?: string;
  /** A deploy base overriding the app's own for this generation, already a path like `/apps/x`; none when absent. */
  base?: string;
  /** A second app beside the project's own: its sources, its output folder name, and the dependencies' extension key. */
  app?: { name: string; src: string; extensionKey?: string; extensionDirs?: string[] };
}

/** The app this generation reads and the folder it writes. */
const sourceFor = (project: string, app: GenerateOptions["app"]): AppSource => {
  if (app === undefined) return { src: join(project, "src"), out: join(project, ".light"), extensionKey: "extension", extensionDirs: [] };
  if (!/^[A-Za-z0-9._-]+$/.test(app.name) || app.name === "." || app.name === "..") throw new Error(`The app's name "${app.name}" is not a folder name (letters, digits, dots, dashes and underscores)`);
  return { src: resolve(app.src), out: join(project, ".light", app.name), extensionKey: app.extensionKey ?? "extension", extensionDirs: (app.extensionDirs ?? []).map((dir) => resolve(dir)) };
};

/** Generate the project's `.light` manifest and entry, or a separate app's under `.light/<name>`; null when there is no `app.ts` or `app.js`. */
export const generate = async (projectPath: string, options: GenerateOptions = {}): Promise<Generated | null> => {
  const project = resolve(projectPath);
  const source = sourceFor(project, options.app);
  const found = appIn(source.src);
  if (found === null) return null;
  const app = found.path;

  const models = flatFiles(join(source.src, "models"));
  const seeds = seedFiles(source.src, found.extension, options.dev !== false);
  const controllers = inStartOrder(flatFiles(join(source.src, "controllers")));
  const views = flatFiles(join(source.src, "views"));
  const routes = routesPathIn(source.src);

  const projectContent = isProjectApp(project, source) ? contentFolders(project).length > 0 : false;
  const info = await infoOf(app, { models: models.length > 0 || projectContent });
  const base = options.base === undefined ? undefined : normalizeBasePath(options.base);
  if (base !== undefined) info.base = base;
  const profile = options.profile === undefined || options.profile === "" ? undefined : options.profile;
  if (profile !== undefined && !info.profiles.includes(profile)) {
    const list = info.profiles.join(", ");
    throw new Error(`The app has no profile "${profile}"; it defines ${list || "none"}`);
  }
  const extension = info.host === "tui" ? ".ts" : found.extension;
  const dir = source.out;
  mkdirSync(dir, { recursive: true });
  const manifest = join(dir, `app${extension}`);
  const main = join(dir, `main${extension}`);
  const part = await hostGeneration(info.host);
  const rootFile = part.rootView ? rootFileOf(views, info.root) : null;
  const dev = options.dev !== false;
  const helpers = { extension, worker: info.worker, dev, info, source, flatFiles, specifierFor, nameOf, writeWhenChanged };
  const locales = writeLocales(project, source, info.locale, helpers);
  const content = await writeContent(project, source, models, extension, helpers);
  const prepared = part.prepare === undefined ? { changed: false, imports: [] } : await part.prepare(project, dir, helpers);
  const appImports = [...locales.imports, ...prepared.imports];
  const extensions = extensionImports(project, source, helpers, options.dev !== false);
  const wroteManifest = writeWhenChanged(manifest, manifestSource(source, app, extension, models, content.specifier, seeds, controllers, views, routes, rootFile, appImports, extensions, profile, base));
  const written = await part.write(project, dir, main, helpers);

  return {
    dir,
    app,
    manifest,
    main,
    classes: written.classes,
    host: info.host,
    extension,
    models: models.map(nameOf),
    seeds: seeds.map(nameOf),
    controllers: controllers.map(nameOf),
    views: views.map(nameOf),
    modes: written.modes,
    routes: routes !== null,
    changed: wroteManifest || locales.changed || content.changed || prepared.changed || written.changed,
  };
};
