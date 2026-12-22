// node-only
/**
 * @file The generation over the fixture app: a sorted static import per file,
 * relative from `.light`, the manifest names its folders give it, and a second
 * run that writes nothing.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { generate } from "../node/generate.ts";

const fixture = fileURLToPath(new URL("./fixtures/web", import.meta.url));
const components = fileURLToPath(new URL("../../components", import.meta.url));
const i18n = fileURLToPath(new URL("../../i18n", import.meta.url));

const copy = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-app-generate-"));
  cpSync(fixture, project, {
    recursive: true,
    filter: (path) => !path.includes("node_modules") && !path.includes("/.light") && !path.includes("/.deployed"),
  });
  const modules = join(project, "node_modules");
  mkdirSync(modules);
  mkdirSync(join(modules, "@lightstart"));
  symlinkSync(realpathSync(join(fixture, "node_modules", "@lightstart", "app")), join(modules, "@lightstart", "app"), "dir");
  return project;
};

/** A copy of the fixture whose project depends on `@lightstart/components`, linked from this checkout. */
const copyWithComponents = (): string => {
  const project = copy();
  const source = join(fixture, "node_modules", "@lightstart");
  const modules = join(project, "node_modules", "@lightstart");
  for (const sub of readdirSync(source)) {
    if (sub === "app" || sub === "components") continue;
    symlinkSync(realpathSync(join(source, sub)), join(modules, sub), "dir");
  }
  symlinkSync(components, join(modules, "components"), "dir");
  const iconify = join(project, "node_modules", "@iconify-json");
  mkdirSync(iconify);
  symlinkSync(realpathSync(fileURLToPath(new URL("../node_modules/@iconify-json/lucide", import.meta.url))), join(iconify, "lucide"), "dir");
  const manifest = readFileSync(join(project, "package.json"), "utf8");
  const pkg = JSON.parse(manifest) as { dependencies?: Record<string, string> };
  pkg.dependencies = { ...(pkg.dependencies ?? {}), "@lightstart/components": "workspace:*" };
  writeFileSync(join(project, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  return project;
};

/** A copy of the components fixture that also depends on `@lightstart/i18n` and has words of its own. */
const copyWithI18n = (): string => {
  const project = copyWithComponents();
  const modules = join(project, "node_modules");
  symlinkSync(i18n, join(modules, "@lightstart", "i18n"), "dir");
  const manifest = readFileSync(join(project, "package.json"), "utf8");
  const pkg = JSON.parse(manifest) as { dependencies?: Record<string, string> };
  pkg.dependencies = { ...(pkg.dependencies ?? {}), "@lightstart/i18n": "workspace:*" };
  writeFileSync(join(project, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  const locales = join(project, "src", "locales");
  mkdirSync(locales);
  writeFileSync(join(locales, "en.ts"), 'export default { greeting: "Hello" };\n');
  writeFileSync(join(locales, "pt.ts"), 'export default { greeting: "Olá" };\n');
  return project;
};

/** Add a dependency name to the project's package.json. */
const declareDependency = (project: string, name: string): void => {
  const path = join(project, "package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8")) as { dependencies?: Record<string, string> };
  pkg.dependencies = { ...(pkg.dependencies ?? {}), [name]: "workspace:*" };
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
};

/** A fake package under the project's node_modules, its package.json naming a one-tag table under `light.tags`. */
const addTagPackage = (project: string, name: string, tag: string, module: string): void => {
  const dir = join(project, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  const style = module.replace(/\.js$/, ".css");
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ name, version: "0.0.0", type: "module", light: { tags: "tags.json" } }, null, 2)}\n`);
  writeFileSync(join(dir, "tags.json"), `${JSON.stringify({ [tag]: { module, style, extends: null, uses: [], loads: [] } }, null, 2)}\n`);
  writeFileSync(join(dir, module), `import { defineComponent } from "@lightstart/light";\n\nexport default defineComponent({ tag: ${JSON.stringify(tag)} });\n`);
  writeFileSync(join(dir, style), `:where(${tag}) {}\n`);
  declareDependency(project, name);
};

/** A fake package naming both a `light.tags` table and a `light.extension`; `devOnly` adds `light.devOnly`. */
const addExtensionTagPackage = (project: string, name: string, tags: Record<string, { module: string; uses?: string[] }>, devOnly = false): void => {
  const dir = join(project, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  const light = devOnly ? { extension: "./extension.js", devOnly: true, tags: "tags.json" } : { extension: "./extension.js", tags: "tags.json" };
  const table: Record<string, unknown> = {};
  for (const [tag, entry] of Object.entries(tags)) {
    const style = entry.module.replace(/\.js$/, ".css");
    table[tag] = { module: entry.module, style, extends: null, uses: entry.uses ?? [], loads: [] };
    writeFileSync(join(dir, entry.module), `import { defineComponent } from "@lightstart/light";\n\nexport default defineComponent({ tag: ${JSON.stringify(tag)} });\n`);
    writeFileSync(join(dir, style), `:where(${tag}) {}\n`);
  }
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ name, version: "0.0.0", type: "module", light }, null, 2)}\n`);
  writeFileSync(join(dir, "tags.json"), `${JSON.stringify(table, null, 2)}\n`);
  writeFileSync(join(dir, "extension.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "tool" });\n');
  declareDependency(project, name);
};

/** A fake package under the project's node_modules, its package.json naming a module under `light.extension`; `devOnly` adds `light.devOnly`. */
const addExtensionPackage = (project: string, name: string, module: string, devOnly = false): void => {
  const dir = join(project, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  const light = devOnly ? { extension: `./${module}`, devOnly: true } : { extension: `./${module}` };
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ name, version: "0.0.0", type: "module", light }, null, 2)}\n`);
  writeFileSync(join(dir, module), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "social" });\n');
  declareDependency(project, name);
};

const main = async (): Promise<void> => {
  const project = copy();
  try {
    const first = await generate(project);
    ok("the fixture has an app", first !== null);
    if (first === null) return done();

    ok("it finds the note model", first.models.join(",") === "note");
    eq("it finds the controllers", first.controllers.join(","), "notes,settings");
    eq("it sorts the views", first.views.join(","), "app-about,app-billing,app-fixed,app-form,app-home,app-item,app-legal,app-plain,app-profile,app-root,app-search,app-settings,app-shell-layout");
    ok("it finds the routes", first.routes);
    ok("the first run wrote", first.changed);

    const source = readFileSync(first.manifest, "utf8");
    ok("the model import is relative from .light", source.includes('import model0 from "../src/models/note.ts";'));
    ok("the controller import is relative from .light", source.includes('import controller0 from "../src/controllers/notes.ts";'));
    ok("the route import is relative from .light", source.includes('import routes from "../src/routes.ts";'));
    ok("a view import is relative and side-effect only", source.includes('import "../src/views/app-root.ts";'));
    ok("the model keeps its file name", source.includes('{ name: "note", model: model0 }'));
    ok("the controller keeps its file name", source.includes('{ name: "notes", controller: controller0 }'));
    ok("the views are named", source.includes('views: ["app-about", "app-billing", "app-fixed", "app-form", "app-home", "app-item", "app-legal", "app-plain", "app-profile", "app-root", "app-search", "app-settings", "app-shell-layout"]'));
    eq("the entry starts the web host with the default preset and adapter", readFileSync(first.main, "utf8"), 'import { start } from "@lightstart/app/web";\nimport manifest from "./app.ts";\nimport themePreset from "@lightstart/light/theme/themes/default.js";\nimport { IndexedDBAdapterType } from "@lightstart/app/web/indexeddb.ts";\nimport { LocalStores } from "@lightstart/app/web/local.ts";\n\nawait start(manifest, {\n  preset: themePreset,\n  adapters: [new IndexedDBAdapterType()],\n  stores: new LocalStores(),\n});\n');
    ok("a project without the components writes none", !existsSync(join(first.dir, "components.ts")) && !existsSync(join(first.dir, "components.css")));
    ok("a project without i18n writes no locales", !existsSync(join(first.dir, "locales.ts")) && !source.includes('import "./locales.ts";'));

    const syncPath = join(first.dir, "sync.ts");
    ok("a project declaring a sync gets .light/sync.ts", existsSync(syncPath));
    const sync = readFileSync(syncPath, "utf8");
    ok("a string-controller sync installs the view plugin", sync.includes("View.use(syncPlugin);"));
    ok("a string-controller sync registers no binder", !sync.includes("registerSyncBinder"));
    const syncAt = source.indexOf('import "./sync.ts";');
    ok("the manifest imports the sync", syncAt >= 0);
    ok("the sync import is before the views", syncAt < source.indexOf('import "../src/views/app-home.ts";'));
    ok("and before every model and controller, whose sync: is checked as it is defined", syncAt < source.indexOf("import model0") && syncAt < source.indexOf("import controller0"));

    const before = statSync(first.manifest).mtimeMs;
    const second = await generate(project);
    ok("a second run changes nothing", second !== null && !second.changed);
    eqn("and writes no file", statSync(first.manifest).mtimeMs, before);

    rmSync(join(project, ".light"), { recursive: true, force: true });
    const again = await generate(project);
    ok("the output is deterministic", again !== null && readFileSync(again.manifest, "utf8") === source);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }

  const withComponents = copyWithComponents();
  try {
    const view = join(withComponents, "src", "views", "app-home.ts");
    writeFileSync(view, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<lc-card><lc-text>Home</lc-text></lc-card>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const first = await generate(withComponents);
    ok("the components app has an app", first !== null);
    if (first === null) return done();

    const module = readFileSync(join(first.dir, "components.ts"), "utf8");
    ok("the components module imports defineTag", module.includes('import { defineTag } from "@lightstart/app/web/tags.ts";'));
    ok("it imports the tag's module", module.includes('import lcCard from "@lightstart/components/layout/card.js";'));
    ok("it defines the base before the tag", module.indexOf('defineTag("lc-container", lcContainer);') < module.indexOf('defineTag("lc-card", lcCard);'));
    ok("it defines the used tag before the tag", module.indexOf('defineTag("lc-icon", lcIcon);') < module.indexOf('defineTag("lc-card", lcCard);'));
    eq("the order is topological with ties by tag", module, 'import { defineTag } from "@lightstart/app/web/tags.ts";\nimport lcContainer from "@lightstart/components/layout/container.js";\nimport lcIcon from "@lightstart/components/display/icon.js";\nimport lcCard from "@lightstart/components/layout/card.js";\nimport lcLabel from "@lightstart/components/form/label.js";\nimport lcForm from "@lightstart/components/form/form.js";\nimport lcText from "@lightstart/components/display/text.js";\nimport { configureOnDemand } from "@lightstart/components/utils/on-demand.js";\n\ndefineTag("lc-container", lcContainer);\ndefineTag("lc-icon", lcIcon);\ndefineTag("lc-card", lcCard);\ndefineTag("lc-label", lcLabel);\ndefineTag("lc-form", lcForm);\ndefineTag("lc-text", lcText);\n\nconfigureOnDemand((tag) => {\n  if (tag === "lc-accordion") return import("@lightstart/components/navigation/accordion.js").then((module) => defineTag("lc-accordion", module.default));\n  if (tag === "lc-button") return import("@lightstart/components/display/button.js").then((module) => defineTag("lc-button", module.default));\n  if (tag === "lc-checkbox") return import("@lightstart/components/form/checkbox.js").then((module) => defineTag("lc-checkbox", module.default));\n  if (tag === "lc-color-picker") return import("@lightstart/components/form/color-picker.js").then((module) => defineTag("lc-color-picker", module.default));\n  if (tag === "lc-file-upload") return import("@lightstart/components/form/file-upload.js").then((module) => defineTag("lc-file-upload", module.default));\n  if (tag === "lc-input") return import("@lightstart/components/form/input.js").then((module) => defineTag("lc-input", module.default));\n  if (tag === "lc-select") return import("@lightstart/components/form/select.js").then((module) => defineTag("lc-select", module.default));\n  if (tag === "lc-textarea") return import("@lightstart/components/form/textarea.js").then((module) => defineTag("lc-textarea", module.default));\n  if (tag === "lc-week-hours") return import("@lightstart/components/form/week-hours.js").then((module) => defineTag("lc-week-hours", module.default));\n  return Promise.resolve();\n});\n');

    eq("the style module has the theme first, then each stylesheet", readFileSync(join(first.dir, "components.css"), "utf8"), '@layer light, light-components;\n@import "../node_modules/@lightstart/light/theme/theme.css";\n@import "./icons.css" layer(light-components);\n@import "../node_modules/@lightstart/components/navigation/accordion.css" layer(light-components);\n@import "../node_modules/@lightstart/components/display/button.css" layer(light-components);\n@import "../node_modules/@lightstart/components/layout/container.css" layer(light-components);\n@import "../node_modules/@lightstart/components/display/icon.css" layer(light-components);\n@import "../node_modules/@lightstart/components/layout/card.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/color-picker.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/file-upload.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/label.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/checkbox.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/form.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/input.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/select.css" layer(light-components);\n@import "../node_modules/@lightstart/components/display/text.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/textarea.css" layer(light-components);\n@import "../node_modules/@lightstart/components/form/week-hours.css" layer(light-components);\n');

    const manifest = readFileSync(first.manifest, "utf8");
    const importAt = manifest.indexOf('import "./components.ts";');
    ok("app.ts imports the components", importAt >= 0);
    ok("the components import is before the views", importAt < manifest.indexOf('import "../src/views/app-home.ts";'));

    const second = await generate(withComponents);
    ok("a second components run changes nothing", second !== null && !second.changed);

    const form = join(withComponents, "src", "views", "app-form.ts");
    writeFileSync(view, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<lc-text>Home</lc-text>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    writeFileSync(form, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppForm extends View {\n  render() {\n    return html`<lc-text>Form</lc-text>`;\n  }\n}\n\nView.register("app-form", AppForm);\n');
    const plain = await generate(withComponents);
    ok("a components app that names no icon writes no icons.css", plain !== null && !existsSync(join(plain.dir, "icons.css")));

    writeFileSync(view, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<lc-icon name="house" solid size="18"></lc-icon><lc-button icon="menu"></lc-button><lc-clipboard></lc-clipboard>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const iconApp = await generate(withComponents);
    ok("an icon app generates", iconApp !== null);
    if (iconApp !== null) {
      ok("it writes icons.css", existsSync(join(iconApp.dir, "icons.css")));
      const icons = readFileSync(join(iconApp.dir, "icons.css"), "utf8");
      ok("the used name has a mask rule", icons.includes(':where(.lc-icon,lc-icon)[name="house"]{--lc-icon-mask:url("data:image/svg+xml,'));
      ok("the solid element has its own rule", icons.includes(':where(.lc-icon,lc-icon)[name="house"][solid]'));
      ok("the numeric size has its rule", icons.includes(':where(.lc-icon,lc-icon)[size="18"]{--lc-icon-size:18px}'));
      ok("an icon attribute is a name", icons.includes('[name="menu"]'));
      ok("a component's declared names are included", icons.includes('[name="copy"]') && icons.includes('[name="check"]'));
      ok("components.css imports the icons", readFileSync(join(iconApp.dir, "components.css"), "utf8").includes('@import "./icons.css" layer(light-components);'));
    }

    const iconFolder = join(withComponents, "icons");
    mkdirSync(iconFolder, { recursive: true });
    writeFileSync(join(iconFolder, "brand-mark.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><!-- a mark --><path d="M1 1" /></svg>\n');
    writeFileSync(join(iconFolder, "house.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 2" /></svg>\n');
    const ownApp = await generate(withComponents);
    ok("an app icon app generates", ownApp !== null);
    if (ownApp !== null) {
      const own = readFileSync(join(ownApp.dir, "icons.css"), "utf8");
      ok("an app icon has a mask even when no source names it", own.includes('[name="brand-mark"]'));
      ok("the app icon wins over the set icon of the same name", own.includes("M2 2"));
    }

    rmSync(join(withComponents, "node_modules", "@iconify-json"), { recursive: true, force: true });
    const withoutSet = await generate(withComponents);
    ok("app icons generate with no set installed", withoutSet !== null && existsSync(join(withoutSet.dir, "icons.css")));
    if (withoutSet !== null) {
      const own = readFileSync(join(withoutSet.dir, "icons.css"), "utf8");
      ok("only the app's icons are written", own.includes('[name="brand-mark"]') && own.includes('[name="house"]') && !own.includes('[name="menu"]'));
    }

    rmSync(iconFolder, { recursive: true, force: true });

    writeFileSync(view, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<lc-form .fields=${[]}></lc-form>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const onDemandApp = await generate(withComponents);
    ok("a form app generates", onDemandApp !== null);
    if (onDemandApp !== null) {
      const formModule = readFileSync(join(onDemandApp.dir, "components.ts"), "utf8");
      ok("the form and its label import statically", formModule.includes('import lcForm from "@lightstart/components/form/form.js";') && formModule.includes('import lcLabel from "@lightstart/components/form/label.js";'));
      ok("it configures the on-demand definer", formModule.includes('import { configureOnDemand } from "@lightstart/components/utils/on-demand.js";'));
      ok("the controls are on demand", formModule.includes('if (tag === "lc-input") return import("@lightstart/components/form/input.js")') && formModule.includes('if (tag === "lc-checkbox") return import("@lightstart/components/form/checkbox.js")'));
      ok("the controls' styles are eager", readFileSync(join(onDemandApp.dir, "components.css"), "utf8").includes('@import "../node_modules/@lightstart/components/form/input.css" layer(light-components);'));
    }

    writeFileSync(view, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<p>Home</p>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    writeFileSync(form, 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppForm extends View {\n  render() {\n    return html`<p>Form</p>`;\n  }\n}\n\nView.register("app-form", AppForm);\n');
    const cleared = await generate(withComponents);
    ok("a project with no tag removes the components files", cleared !== null && cleared.changed && !existsSync(join(cleared.dir, "components.ts")) && !existsSync(join(cleared.dir, "components.css")));
    ok("and removes the icons stylesheet", cleared !== null && !existsSync(join(cleared.dir, "icons.css")));
    ok("and app.ts no longer imports them", cleared !== null && !readFileSync(cleared.manifest, "utf8").includes('import "./components.ts";'));
  } finally {
    rmSync(withComponents, { recursive: true, force: true });
  }

  const withTags = copyWithComponents();
  try {
    addTagPackage(withTags, "@acme/camera", "cam-preview", "cam-preview.js");
    writeFileSync(join(withTags, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<lc-card><cam-preview></cam-preview></lc-card>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const first = await generate(withTags);
    ok("a project with a tags package has an app", first !== null);
    if (first === null) return done();

    const module = readFileSync(join(first.dir, "components.ts"), "utf8");
    ok("a component's module is imported from its package", module.includes('import lcCard from "@lightstart/components/layout/card.js";'));
    ok("the package's module is imported from its package", module.includes('import camPreview from "@acme/camera/cam-preview.js";'));
    ok("the package's tag is defined", module.includes('defineTag("cam-preview", camPreview);'));

    const style = readFileSync(join(first.dir, "components.css"), "utf8");
    ok("a component's style is imported from its package", style.includes('@import "../node_modules/@lightstart/components/layout/card.css" layer(light-components);'));
    ok("the package's style is imported from its package", style.includes('@import "../node_modules/@acme/camera/cam-preview.css" layer(light-components);'));

    const second = await generate(withTags);
    ok("a second tags run changes nothing", second !== null && !second.changed);
  } finally {
    rmSync(withTags, { recursive: true, force: true });
  }

  const withClash = copyWithComponents();
  try {
    addTagPackage(withClash, "@acme/camera", "cam-preview", "cam-preview.js");
    addTagPackage(withClash, "@acme/maps", "cam-preview", "cam-preview.js");
    writeFileSync(join(withClash, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<cam-preview></cam-preview>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const message = await generate(withClash).then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    ok("a tag two packages define fails naming the tag", message.includes("cam-preview"));
    ok("the collision names both packages", message.includes("@acme/camera") && message.includes("@acme/maps"));
  } finally {
    rmSync(withClash, { recursive: true, force: true });
  }

  const withI18n = copyWithI18n();
  try {
    const first = await generate(withI18n);
    ok("the i18n app has an app", first !== null);
    if (first === null) return done();

    const path = join(first.dir, "locales.ts");
    ok("a project on i18n gets .light/locales.ts", existsSync(path));
    const source = readFileSync(path, "utf8");
    ok("it configures i18n", source.includes('import { applyLanguage, configureI18n, onLanguageSet } from "@lightstart/i18n";'));
    ok("it follows route locales", source.includes("onRouteLocale((locale) => applyLanguage(locale));"));
    ok("it navigates when the language is set", source.includes("onLanguageSet((locale) => navigateLocale(locale));"));
    ok("it imports each package's language file", source.includes('import locale0 from "@lightstart/components/locales/en.js";'));
    ok("it imports the project's own words", source.includes('import locale3 from "../src/locales/en.ts";'));
    ok("the package's words come before the project's", source.indexOf('"@lightstart/components/locales/en.js"') < source.indexOf('"../src/locales/en.ts"'));
    ok("the project's key wins over the package's", source.includes("en: merge(merge({}, locale0), locale3),"));
    ok("a language only the package has is still there", source.includes("es: merge({}, locale1),"));
    ok("the locales are every language found", source.includes('locales: ["en", "es", "pt"],'));
    ok("the default is the app's locale", source.includes('defaultLocale: "en",'));

    const manifest = readFileSync(first.manifest, "utf8");
    const importAt = manifest.indexOf('import "./locales.ts";');
    ok("app.ts imports the locales", importAt >= 0);
    ok("the locales import is before the views", importAt < manifest.indexOf('import "../src/views/app-about.ts";'));

    const second = await generate(withI18n);
    ok("a second i18n run changes nothing", second !== null && !second.changed);

    writeFileSync(join(withI18n, "src", "locales", "pt-BR.ts"), 'export default { greeting: "Oi" };\n');
    const regional = await generate(withI18n);
    const regionalSource = regional === null ? "" : readFileSync(path, "utf8");
    ok("a regional language merges over its base language's words, the packages' then the project's", regionalSource.includes('"pt-BR": merge(merge(merge({}, locale2), locale5), locale4),'));
    ok("the base language keeps only its own", regionalSource.includes("pt: merge(merge({}, locale2), locale5),"));

    const manifestPath = join(withI18n, "package.json");
    const pkg = JSON.parse(readFileSync(manifestPath, "utf8")) as { dependencies?: Record<string, string> };
    if (pkg.dependencies !== undefined) delete pkg.dependencies["@lightstart/i18n"];
    writeFileSync(manifestPath, `${JSON.stringify(pkg, null, 2)}\n`);
    const cleared = await generate(withI18n);
    ok("a project no longer on i18n removes the file", cleared !== null && cleared.changed && !existsSync(path));
    ok("and app.ts no longer imports it", cleared !== null && !readFileSync(cleared.manifest, "utf8").includes('import "./locales.ts";'));
  } finally {
    rmSync(withI18n, { recursive: true, force: true });
  }

  const withModelSync = copy();
  try {
    writeFileSync(
      join(withModelSync, "src", "views", "app-home.ts"),
      'import View from "@lightstart/light";\nimport T from "@lightstart/light/types";\nimport { html } from "@lightstart/light/html";\nimport note from "../models/note.ts";\n\nclass AppHome extends View {\n  static props = { rows: T.array({ sync: note, query: { order: "text" } }) };\n\n  render() {\n    return html`<p>Home</p>`;\n  }\n}\n\nView.register("app-home", AppHome);\n',
    );
    const first = await generate(withModelSync);
    ok("the model-sync app has an app", first !== null);
    if (first === null) return done();
    const path = join(first.dir, "sync.ts");
    const source = readFileSync(path, "utf8");
    ok("a model sync installs the view plugin", source.includes("View.use(syncPlugin);"));
    ok("a model sync registers the binder", source.includes('import { registerSyncBinder } from "@lightstart/light/controller";') && source.includes('import { modelBinder } from "@lightstart/light/model/binder";') && source.includes("registerSyncBinder(modelBinder);"));

    writeFileSync(join(withModelSync, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<p>Home</p>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const cleared = await generate(withModelSync);
    ok("a project with no sync removes the install file", cleared !== null && cleared.changed && !existsSync(path));
    ok("and app.ts no longer imports it", cleared !== null && !readFileSync(cleared.manifest, "utf8").includes('import "./sync.ts";'));

    addTagPackage(withModelSync, "@acme/link", "link-sheet", "link-sheet.js");
    writeFileSync(join(withModelSync, "node_modules", "@acme/link", "link-sheet.js"), 'import { defineComponent } from "@lightstart/light";\nimport T from "@lightstart/light/types";\nimport link from "./link.js";\n\nexport default defineComponent({ tag: "link-sheet", props: { status: T.string({ sync: link }) } });\n');
    writeFileSync(join(withModelSync, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<link-sheet></link-sheet>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const packaged = await generate(withModelSync);
    ok("a used package tag whose module declares a sync installs the view plugin", packaged !== null && existsSync(path) && readFileSync(path, "utf8").includes("View.use(syncPlugin);"));
    ok("and its target registers no model binder", !readFileSync(path, "utf8").includes("registerSyncBinder"));
  } finally {
    rmSync(withModelSync, { recursive: true, force: true });
  }

  const jsApp = copy();
  try {
    writeFileSync(join(jsApp, "src", "app.js"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web", host: "web" });\n');
    rmSync(join(jsApp, "src", "app.ts"));
    const first = await generate(jsApp);
    ok("a JavaScript app gets .light/sync.js", first !== null && existsSync(join(first.dir, "sync.js")));
    ok("a JavaScript app does not get a TypeScript install", first !== null && !existsSync(join(first.dir, "sync.ts")));
  } finally {
    rmSync(jsApp, { recursive: true, force: true });
  }

  const withProfiles = copy();
  try {
    writeFileSync(join(withProfiles, "src", "app.ts"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web", host: "web", url: "https://fixture.example", layout: "app-shell-layout", profiles: { public: { extensions: { off: ["social"] } } } });\n');
    const profiled = await generate(withProfiles, { profile: "public" });
    ok("a generation with a profile has an app", profiled !== null);
    if (profiled === null) return done();
    const source = readFileSync(profiled.manifest, "utf8");
    ok("the manifest carries the chosen profile", source.includes('  profile: "public",'));

    const plain = await generate(withProfiles);
    ok("a generation with no profile changes the manifest", plain !== null && plain.changed);
    ok("a generation with no profile writes no profile", plain !== null && !readFileSync(plain.manifest, "utf8").includes("profile:"));

    const unknown = await generate(withProfiles, { profile: "private" }).then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    ok("an unknown profile fails naming it and the ones it defines", unknown === 'The app has no profile "private"; it defines public');

    writeFileSync(join(withProfiles, "src", "app.ts"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-web", host: "web" });\n');
    const none = await generate(withProfiles, { profile: "private" }).then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    ok("an app with no profiles defines none", none === 'The app has no profile "private"; it defines none');
  } finally {
    rmSync(withProfiles, { recursive: true, force: true });
  }

  const withExtensions = copy();
  try {
    addExtensionPackage(withExtensions, "@acme/social", "extension.js");
    const extensions = join(withExtensions, "src", "extensions");
    mkdirSync(extensions);
    writeFileSync(join(extensions, "local.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "local" });\n');
    const first = await generate(withExtensions);
    ok("the extensions app has an app", first !== null);
    if (first === null) return done();

    const source = readFileSync(first.manifest, "utf8");
    ok("a package's extension is imported from its package", source.includes('import extension0 from "@acme/social/extension.js";'));
    ok("the app's own extension is imported relative from .light", source.includes('import extension1 from "../src/extensions/local.js";'));
    ok("the package's extension comes before the app's own", source.indexOf('"@acme/social/extension.js"') < source.indexOf('"../src/extensions/local.js"'));
    ok("the record lists the extensions in order", source.includes("extensions: [extension0, extension1],"));
    const extensionAt = source.indexOf('import extension0 from "@acme/social/extension.js";');
    ok("the extension imports are before the models", extensionAt < source.indexOf("import model0"));
    ok("the extension imports are before the controllers and views", extensionAt < source.indexOf("import controller0") && extensionAt < source.indexOf('import "../src/views/app-root.ts";'));

    const second = await generate(withExtensions);
    ok("a second extensions run changes nothing", second !== null && !second.changed);
  } finally {
    rmSync(withExtensions, { recursive: true, force: true });
  }
  const withDevExtensions = copy();
  try {
    addExtensionPackage(withDevExtensions, "@acme/hidden", "extension.js", true);
    addExtensionPackage(withDevExtensions, "@acme/social", "extension.js");
    const extensions = join(withDevExtensions, "src", "extensions");
    mkdirSync(extensions);
    writeFileSync(join(extensions, "local.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "local" });\n');
    writeFileSync(join(extensions, "local.dev.ts"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "local-dev" });\n');

    const development = await generate(withDevExtensions);
    ok("the dev extensions app has an app", development !== null);
    if (development === null) return done();
    const devSource = readFileSync(development.manifest, "utf8");
    ok("a dev-only package extension is imported with dev", devSource.includes('import extension0 from "@acme/hidden/extension.js";'));
    ok("a normal package extension is imported with dev", devSource.includes('"@acme/social/extension.js"'));
    ok("an app's .dev extension is imported with dev", devSource.includes('"../src/extensions/local.dev.ts"'));
    ok("an app's normal extension is imported with dev", devSource.includes('"../src/extensions/local.js"'));

    const release = await generate(withDevExtensions, { dev: false });
    ok("a release generation changes the manifest", release !== null && release.changed);
    if (release === null) return done();
    const releaseSource = readFileSync(release.manifest, "utf8");
    ok("a dev-only package extension is left out of a release", !releaseSource.includes("@acme/hidden"));
    ok("an app's .dev extension is left out of a release", !releaseSource.includes("local.dev"));
    ok("a normal package extension stays in a release", releaseSource.includes('"@acme/social/extension.js"'));
    ok("an app's normal extension stays in a release", releaseSource.includes('"../src/extensions/local.js"'));
  } finally {
    rmSync(withDevExtensions, { recursive: true, force: true });
  }

  const withExtensionTags = copy();
  try {
    addTagPackage(withExtensionTags, "@acme/widgets", "wid-frame", "wid-frame.js");
    addExtensionTagPackage(withExtensionTags, "@example/tool", {
      "tool-panel": { module: "tool-panel.js", uses: ["wid-frame"] },
      "tool-page": { module: "tool-page.js" },
    });
    const first = await generate(withExtensionTags);
    ok("an extension-tags app has an app", first !== null);
    if (first === null) return done();

    const module = readFileSync(join(first.dir, "components.ts"), "utf8");
    ok("every tag of a running extension's table is defined", module.includes('defineTag("tool-panel", toolPanel);') && module.includes('defineTag("tool-page", toolPage);'));
    ok("a tag it uses from another package is defined", module.includes('defineTag("wid-frame", widFrame);'));
    ok("the used tag is defined before the tag that uses it", module.indexOf('defineTag("wid-frame", widFrame);') < module.indexOf('defineTag("tool-panel", toolPanel);'));
    ok("the extension's tags are imported from its package", module.includes('import toolPanel from "@example/tool/tool-panel.js";') && module.includes('import toolPage from "@example/tool/tool-page.js";'));

    const style = readFileSync(join(first.dir, "components.css"), "utf8");
    ok("the extension's stylesheets are imported", style.includes('@import "../node_modules/@example/tool/tool-panel.css" layer(light-components);') && style.includes('@import "../node_modules/@example/tool/tool-page.css" layer(light-components);'));
    ok("the used tag's stylesheet is imported", style.includes('@import "../node_modules/@acme/widgets/wid-frame.css" layer(light-components);'));
    ok("the styles are in dependency order", style.indexOf("wid-frame.css") < style.indexOf("tool-panel.css"));

    const manifest = readFileSync(first.manifest, "utf8");
    ok("the manifest imports the components", manifest.includes('import "./components.ts";'));
  } finally {
    rmSync(withExtensionTags, { recursive: true, force: true });
  }

  const withDevExtensionTags = copy();
  try {
    addTagPackage(withDevExtensionTags, "@acme/widgets", "wid-frame", "wid-frame.js");
    addExtensionTagPackage(
      withDevExtensionTags,
      "@example/tool",
      {
        "tool-panel": { module: "tool-panel.js", uses: ["wid-frame"] },
        "tool-page": { module: "tool-page.js" },
      },
      true,
    );
    const release = await generate(withDevExtensionTags, { dev: false });
    ok("a dev-only extension's tags are not defined in a release", release !== null && !existsSync(join(release.dir, "components.ts")) && !existsSync(join(release.dir, "components.css")));

    writeFileSync(join(withDevExtensionTags, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<tool-panel></tool-panel>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const written = await generate(withDevExtensionTags, { dev: false });
    ok("a release generation with a written tag has an app", written !== null);
    if (written === null) return done();
    const module = readFileSync(join(written.dir, "components.ts"), "utf8");
    ok("a written dev-only tag is defined, with its used tag", module.includes('defineTag("tool-panel", toolPanel);') && module.includes('defineTag("wid-frame", widFrame);'));
    ok("its other tags stay out of a release", !module.includes("toolPage"));
    ok("only the written tag's styles are imported", readFileSync(join(written.dir, "components.css"), "utf8").includes("tool-panel.css") && !readFileSync(join(written.dir, "components.css"), "utf8").includes("tool-page.css"));
  } finally {
    rmSync(withDevExtensionTags, { recursive: true, force: true });
  }

  const withSyncedExtension = copy();
  try {
    writeFileSync(join(withSyncedExtension, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<p>Home</p>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const plain = await generate(withSyncedExtension);
    ok("without the extension the app installs no sync plugin", plain !== null && !existsSync(join(plain.dir, "sync.ts")));
    addExtensionTagPackage(withSyncedExtension, "@example/tool", { "tool-page": { module: "tool-page.js" } }, true);
    writeFileSync(
      join(withSyncedExtension, "node_modules", "@example/tool", "tool-page.js"),
      'import { defineComponent } from "@lightstart/light";\nimport T from "@lightstart/light/types";\n\nexport default defineComponent({ tag: "tool-page", props: { doc: T.object({ sync: "tool" }) } });\n',
    );
    const dev = await generate(withSyncedExtension);
    ok("a synced extension app has an app", dev !== null);
    if (dev === null) return done();
    ok("a running extension's tag that declares a sync: installs the sync plugin", existsSync(join(dev.dir, "sync.ts")) && readFileSync(join(dev.dir, "sync.ts"), "utf8").includes("View.use(syncPlugin);"));
    ok("the manifest imports the sync install", readFileSync(dev.manifest, "utf8").includes('import "./sync.ts";'));
    const release = await generate(withSyncedExtension, { dev: false });
    ok("a release leaving the dev-only extension out installs no sync plugin for it", release !== null && !existsSync(join(release.dir, "sync.ts")));
  } finally {
    rmSync(withSyncedExtension, { recursive: true, force: true });
  }

  const withIconHelpers = copyWithComponents();
  try {
    addExtensionTagPackage(withIconHelpers, "@example/tool", { "tool-page": { module: "tool-page.js" } });
    const tool = join(withIconHelpers, "node_modules", "@example/tool");
    writeFileSync(join(tool, "tool-page.js"), 'import { defineComponent } from "@lightstart/light";\nimport { header } from "./parts/header.js";\n\nexport default defineComponent({ tag: "tool-page", render: () => header() });\n');
    mkdirSync(join(tool, "parts"));
    writeFileSync(join(tool, "parts", "header.js"), 'import { html } from "@lightstart/light/html";\n\nexport const header = () => html`<lc-icon name="star"></lc-icon>`;\n');
    writeFileSync(join(tool, "extension.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nconst section = { id: "tool", title: "Tool", icon: "calendar", path: "/tool" };\n\nexport default defineExtension({ name: "tool", fills: [], meta: section });\n');
    const generated = await generate(withIconHelpers);
    ok("an icon-helper app has an app", generated !== null);
    if (generated === null) return done();
    const icons = readFileSync(join(generated.dir, "icons.css"), "utf8");
    ok("an icon a tag module's own helper draws is in icons.css", icons.includes('[name="star"]'));
    ok("an icon a running extension's module names is in icons.css", icons.includes('[name="calendar"]'));
  } finally {
    rmSync(withIconHelpers, { recursive: true, force: true });
  }

  const withPlainTags = copy();
  try {
    addTagPackage(withPlainTags, "@acme/camera", "cam-preview", "cam-preview.js");
    const untouched = await generate(withPlainTags);
    ok("a tag package that is not an extension defines nothing unwritten", untouched !== null && !existsSync(join(untouched.dir, "components.ts")) && !existsSync(join(untouched.dir, "components.css")));

    writeFileSync(join(withPlainTags, "src", "views", "app-home.ts"), 'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AppHome extends View {\n  render() {\n    return html`<cam-preview></cam-preview>`;\n  }\n}\n\nView.register("app-home", AppHome);\n');
    const written = await generate(withPlainTags);
    ok("a non-extension tag package still defines what the sources write", written !== null && existsSync(join(written.dir, "components.ts")) && readFileSync(join(written.dir, "components.ts"), "utf8").includes('defineTag("cam-preview", camPreview);'));
  } finally {
    rmSync(withPlainTags, { recursive: true, force: true });
  }
  done();
};

await main();
