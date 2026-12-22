// node-only
/**
 * @file The web entry imports exactly the feature modules the app's config
 * uses: the theme's one preset module, transitions and args when declared,
 * and the IndexedDB adapter type for a store naming `indexeddb`, a function
 * adapter, or an unsaid adapter when the app has models.
 */

import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, ok } from "@lightstart/test/assert.ts";
import { generate } from "../node/generate.ts";

const fixture = fileURLToPath(new URL("./fixtures/web-js", import.meta.url));
const typed = fileURLToPath(new URL("./fixtures/web", import.meta.url));

const copy = (source: string, options: { models?: boolean } = {}): string => {
  const project = mkdtempSync(join(tmpdir(), "light-app-web-features-generate-"));
  cpSync(fixture, project, {
    recursive: true,
    filter: (path) => !path.includes("node_modules") && !path.includes("/.light") && !path.includes("/.deployed"),
  });
  const modules = join(project, "node_modules");
  const from = join(typed, "node_modules");
  mkdirSync(modules);
  for (const name of readdirSync(from)) {
    if (name === "@lightstart") {
      mkdirSync(join(modules, name));
      for (const sub of readdirSync(join(from, name))) symlinkSync(realpathSync(join(from, name, sub)), join(modules, name, sub), "dir");
    } else symlinkSync(realpathSync(join(from, name)), join(modules, name), "dir");
  }
  if (options.models === false) rmSync(join(project, "src", "models"), { recursive: true, force: true });
  writeFileSync(join(project, "src", "app.js"), source);
  return project;
};

const entryFor = async (source: string, options: { models?: boolean } = {}): Promise<string> => {
  const project = copy(source, options);
  try {
    const generated = await generate(project);
    if (generated === null) throw new Error("the fixture did not generate");
    return readFileSync(generated.main, "utf8");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
};

const errorFor = async (source: string): Promise<string> => {
  const project = copy(source, { models: false });
  try {
    await generate(project);
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
};

const APP = (extra: string): string => `import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", host: "web", ${extra}stores: { main: { adapter: "memory" } } });\n`;

const main = async (): Promise<void> => {
  const plain = await entryFor(APP(""));
  ok("a memory app imports no optional adapter or feature", !plain.includes("IndexedDBAdapterType") && !plain.includes("Transitions") && !plain.includes("Utilities") && !plain.includes("queryArgs") && !plain.includes("WorkerStores"));
  ok("a memory app starts with the local stores", plain.includes('import { LocalStores } from "@lightstart/app/web/local.ts";') && plain.includes("stores: new LocalStores(),"));

  const features = await entryFor(APP('transitions: true, args: { greeting: { default: "hi" } }, '));
  ok("transitions import their module", features.includes('import { Transitions } from "@lightstart/app/web/transitions.ts";'));
  ok("args import the query parser", features.includes('import { queryArgs } from "@lightstart/app/web/args.ts";'));
  ok("transitions and args import no IndexedDB adapter type", !features.includes("IndexedDBAdapterType"));
  ok("the options are passed to start", features.includes("transitions: new Transitions(),") && features.includes("args: queryArgs,"));

  const utilities = await entryFor(APP("utilities: true, "));
  ok("utilities import their module", utilities.includes('import { Utilities } from "@lightstart/app/web/utilities.ts";'));
  ok("utilities import no IndexedDB adapter type", !utilities.includes("IndexedDBAdapterType"));
  ok("the utilities option is passed to start", utilities.includes("utilities: new Utilities(),"));

  const implied = await entryFor('import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", host: "web" });\n');
  ok("a store with no adapter and models imports the IndexedDB adapter type", implied.includes('import { IndexedDBAdapterType } from "@lightstart/app/web/indexeddb.ts";'));
  ok("and passes its adapter types", implied.includes("adapters: [new IndexedDBAdapterType()],"));

  const noModels = await entryFor('import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", host: "web" });\n', { models: false });
  ok("a store with no adapter and no models imports no IndexedDB adapter type", !noModels.includes("IndexedDBAdapterType") && !noModels.includes("adapters:"));

  const literal = await entryFor('import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", host: "web", stores: { main: { adapter: "indexeddb" } } });\n', { models: false });
  ok("a store naming indexeddb keeps the adapter even with no models", literal.includes('import { IndexedDBAdapterType } from "@lightstart/app/web/indexeddb.ts";'));

  const memory = await entryFor(APP(""));
  ok("a store naming memory imports no IndexedDB adapter even with models", !memory.includes("IndexedDBAdapterType"));

  const chosen = await entryFor('import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web-js", host: "web", stores: { main: { adapter: (args) => (args.flag("memory") ? "memory" : "indexeddb") } } });\n', { models: false });
  ok("an adapter that is a function imports every web adapter type, even with no models", chosen.includes("IndexedDBAdapterType"));

  const defaultTheme = await entryFor(APP(""));
  ok("an app without a theme imports the default preset module", defaultTheme.includes('import themePreset from "@lightstart/light/theme/themes/default.js";') && defaultTheme.includes("  preset: themePreset,"));
  ok("and imports no preset loader", !defaultTheme.includes("theme/presets.js"));
  ok("and no other preset module", !defaultTheme.includes("neobrutalist") && !defaultTheme.includes("daisy") && !defaultTheme.includes("gruvbox"));

  const namedTheme = await entryFor(APP('theme: "daisy", '));
  ok("a named preset imports only that preset module", namedTheme.includes('import themePreset from "@lightstart/light/theme/themes/daisy.js";') && namedTheme.includes("  preset: themePreset,"));
  ok("and imports no other preset or preset loader", !namedTheme.includes("themes/default.js") && !namedTheme.includes("neobrutalist") && !namedTheme.includes("gruvbox") && !namedTheme.includes("theme/presets.js"));

  const objectTheme = await entryFor(APP('theme: { color: { primary: "#123456" } }, '));
  ok("a theme object imports no preset module or preset loader", !objectTheme.includes("theme/themes/") && !objectTheme.includes("theme/presets.js") && !objectTheme.includes("preset:"));

  const unknown = await errorFor(APP('theme: "solarized", '));
  ok("an unknown preset fails generation naming it and the presets that exist", unknown.includes('"solarized"') && unknown.includes("default, neobrutalist, daisy, gruvbox-dark, gruvbox-light"));

  const fallback = await entryFor('import { defineApp } from "@lightstart/app";\n\nthrow new Error("unreadable");\n\nexport default defineApp({ name: "fixture-web-js", host: "web" });\n');
  ok("an unreadable app keeps the any-preset loader fallback", fallback.includes('import { loadPreset } from "@lightstart/light/theme/presets.js";') && fallback.includes("themePreset") && fallback.includes("  preset: themePreset,"));
  done();
};

await main();
