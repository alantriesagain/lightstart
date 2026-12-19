// node-only
/**
 * @file The built-in sources: Light models as entities, a Light app's controllers, views and
 * models with their links, and a workspace's packages, plus an end-to-end blueprint load.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { loadBlueprint } from "../load.ts";
import { lightApp, lightModels, workspace } from "../sources.ts";
import type { SourceContext } from "../types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");
const repoRoot = resolve(here, "../../..");

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
const isDir = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
const entries = (dir: string): string[] => {
  try {
    return readdirSync(dir).sort(compare);
  } catch {
    return [];
  }
};
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const globFiles = (baseDir: string, pattern: string): string[] => {
  const segments = pattern
    .split("\\")
    .join("/")
    .replace(/^\.\//, "")
    .split("/")
    .filter((segment) => segment.length > 0);
  const out = new Set<string>();
  const walk = (dirAbs: string, dirRel: string, index: number): void => {
    if (index >= segments.length) {
      if (isFile(dirAbs)) out.add(dirRel);
      return;
    }
    const segment = segments[index]!;
    if (segment === "**") {
      walk(dirAbs, dirRel, index + 1);
      for (const name of entries(dirAbs)) {
        const full = join(dirAbs, name);
        if (!isDir(full)) continue;
        walk(full, dirRel ? `${dirRel}/${name}` : name, index);
      }
      return;
    }
    if (segment.includes("*")) {
      const match = new RegExp(`^${segment.split("*").map(escapeRegExp).join("[^/]*")}$`);
      for (const name of entries(dirAbs)) {
        if (!match.test(name)) continue;
        const full = join(dirAbs, name);
        const nextRel = dirRel ? `${dirRel}/${name}` : name;
        if (index === segments.length - 1) {
          if (isFile(full)) out.add(nextRel);
        } else if (isDir(full)) {
          walk(full, nextRel, index + 1);
        }
      }
      return;
    }
    const full = join(dirAbs, segment);
    const nextRel = dirRel ? `${dirRel}/${segment}` : segment;
    if (index === segments.length - 1) {
      if (isFile(full)) out.add(nextRel);
    } else if (isDir(full)) {
      walk(full, nextRel, index + 1);
    }
  };
  walk(baseDir, "", 0);
  return [...out].sort(compare);
};

const resolvePath = (root: string, path: string): string => (isAbsolute(path) ? path : join(root, path));

const contextFor = (root: string): SourceContext => ({
  root,
  glob: (pattern: string): string[] => globFiles(root, pattern),
  exists: (path: string): boolean => existsSync(resolvePath(root, path)),
  read: (path: string): string => readFileSync(resolvePath(root, path), "utf8"),
  readJson: (path: string): unknown => JSON.parse(readFileSync(resolvePath(root, path), "utf8")) as unknown,
});

const captureWarn = async <T>(run: () => Promise<T>): Promise<{ value: T; warnings: string[] }> => {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]): void => {
    warnings.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    return { value: await run(), warnings };
  } finally {
    console.warn = original;
  }
};

const write = (root: string, rel: string, text: string): void => {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const projects: string[] = [];

try {
  const ctx = contextFor(fixtures);

  const modelsSource = lightModels("models");
  eq("lightModels is named light-models by default", modelsSource.name, "light-models");
  const modelsRun = await captureWarn(async () => await modelsSource.run(ctx));
  const modelPart = modelsRun.value;
  eq("models are nodes ordered by id, broken module skipped", JSON.stringify(Object.keys(modelPart.nodes ?? {})), '["model.post","model.user"]');
  eq("a broken model module warns once with the package prefix", String(modelsRun.warnings.length), "1");
  ok("the model warning names the skipped module", modelsRun.warnings[0]?.startsWith("[@lightstart/blueprint]") === true && modelsRun.warnings[0]?.includes("models/broken.js") === true);

  const user = modelPart.nodes?.["model.user"]!;
  const post = modelPart.nodes?.["model.post"]!;
  eq(
    "a user model node carries entity kind, source, tags and @file summary",
    JSON.stringify([user.kind, user.name, user.source, user.tags, user.summary]),
    '["entity","user",["models/user.js"],["model"],"A person using the app."]',
  );
  eq(
    "user fields start with the id and type relationships with cardinality",
    JSON.stringify(user.fields),
    JSON.stringify([
      { name: "id", type: "string", key: "pk" },
      { name: "name", type: "string" },
      { name: "posts", type: "→ post[]", ref: "model.post", cardinality: "*" },
    ]),
  );
  eq(
    "a model's store adds a store tag and belongs adds fk and ref",
    JSON.stringify([post.tags, post.fields]),
    JSON.stringify([
      ["model", "store:device"],
      [
        { name: "id", type: "string", key: "pk" },
        { name: "author", type: "→ user", key: "fk", ref: "model.user", cardinality: "1" },
        { name: "title", type: "string?" },
      ],
    ]),
  );

  const titledModels = await captureWarn(async () => await lightModels("models", { under: "data", prefix: "p.", name: "custom" }).run(ctx));
  eq("lightModels keeps a custom name", titledModels.value.nodes?.["p.user"]?.parent ?? "", "data");
  eq("a custom prefix changes the id and relationship refs", titledModels.value.nodes?.["p.post"]?.fields?.[1]?.ref ?? "", "p.user");

  const appSource = lightApp("app", { under: "app" });
  eq("lightApp is named light-app by default", appSource.name, "light-app");
  const appRun = await captureWarn(async () => await appSource.run(ctx));
  const appPart = appRun.value;
  eq("the app source warns for no broken modules", String(appRun.warnings.length), "0");
  eq(
    "the app creates groups, controllers, views and models",
    JSON.stringify(Object.keys(appPart.nodes ?? {})),
    JSON.stringify([
      "app.controller.notes",
      "app.controller.session",
      "app.controllers",
      "app.models",
      "app.view.notes-list",
      "app.views",
      "model.note",
    ]),
  );
  eq(
    "a controller node has its group parent, source, tags and summary",
    JSON.stringify([appPart.nodes?.["app.controller.notes"]?.kind, appPart.nodes?.["app.controller.notes"]?.parent, appPart.nodes?.["app.controller.notes"]?.source, appPart.nodes?.["app.controller.notes"]?.tags, appPart.nodes?.["app.controller.notes"]?.summary]),
    '["component","app.controllers",["app/src/controllers/notes.js"],["controller"],"Notes controller."]',
  );
  eq(
    "a view node has its group parent, source, tags and summary",
    JSON.stringify([appPart.nodes?.["app.view.notes-list"]?.kind, appPart.nodes?.["app.view.notes-list"]?.parent, appPart.nodes?.["app.view.notes-list"]?.source, appPart.nodes?.["app.view.notes-list"]?.tags, appPart.nodes?.["app.view.notes-list"]?.summary]),
    '["component","app.views",["app/src/views/notes-list.js"],["view"],"The notes list view."]',
  );
  eq(
    "the groups and model nodes carry their names and parents",
    JSON.stringify([
      appPart.nodes?.["app.controllers"]?.kind,
      appPart.nodes?.["app.controllers"]?.name,
      appPart.nodes?.["app.controllers"]?.parent,
      appPart.nodes?.["app.views"]?.name,
      appPart.nodes?.["app.models"]?.name,
      appPart.nodes?.["model.note"]?.parent,
      appPart.nodes?.["model.note"]?.kind,
    ]),
    '["group","Controllers","app","Views","Models","app.models","entity"]',
  );
  eq(
    "the app links views to controllers, controllers to controllers and models, and sync",
    JSON.stringify((appPart.links ?? []).map((link) => [link.from, link.to, link.kind ?? "uses", link.label])),
    JSON.stringify([
      ["app.controller.notes", "app.controller.session", "uses", "uses"],
      ["app.controller.notes", "model.note", "reads", "model"],
      ["app.view.notes-list", "app.controller.notes", "uses", "uses"],
      ["app.view.notes-list", "app.controller.session", "uses", "sync"],
    ]),
  );
  eq("each app link appears once", String(appPart.links?.length ?? 0), "4");

  const noModels = await lightApp("app", { under: "app", models: false }).run(ctx);
  ok("models: false leaves out the models group and model nodes", noModels.nodes?.["app.models"] === undefined && noModels.nodes?.["model.note"] === undefined);
  eq(
    "models: false still links a controller to model.<name>",
    JSON.stringify(noModels.links?.find((link) => link.kind === "reads") ?? null),
    JSON.stringify({ from: "app.controller.notes", to: "model.note", kind: "reads", label: "model" }),
  );

  const wsSource = workspace(["ws/packages/*"], { under: "repo" });
  eq("workspace is named workspace by default", wsSource.name, "workspace");
  const wsPart = await wsSource.run(ctx);
  eq("workspace nodes are ordered by id", JSON.stringify(Object.keys(wsPart.nodes ?? {})), '["pkg.a","pkg.b"]');
  eq(
    "a workspace package node holds its package.json fields",
    JSON.stringify([wsPart.nodes?.["pkg.a"]?.kind, wsPart.nodes?.["pkg.a"]?.name, wsPart.nodes?.["pkg.a"]?.tech, wsPart.nodes?.["pkg.a"]?.summary, wsPart.nodes?.["pkg.a"]?.source, wsPart.nodes?.["pkg.a"]?.parent]),
    '["component","@x/a","package","Package A",["ws/packages/a/package.json"],"repo"]',
  );
  eq(
    "workspace links a package to the matched package it depends on",
    JSON.stringify(wsPart.links),
    JSON.stringify([{ from: "pkg.a", to: "pkg.b", kind: "depends" }]),
  );
  const containers = await workspace(["ws/packages/*"], { prefix: "p/", kind: "container" }).run(ctx);
  eq("workspace options set the prefix and kind", JSON.stringify([containers.nodes?.["p/a"]?.kind, containers.nodes?.["p/a"]?.parent ?? null]), '["container",null]');

  const root = mkdtempSync(join(tmpdir(), "light-blueprint-sources-"));
  projects.push(root);
  cpSync(fixtures, root, { recursive: true });
  symlinkSync(join(repoRoot, "node_modules"), join(root, "node_modules"), "dir");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "tmp-project", type: "module" }));
  const sourcesUrl = pathToFileURL(join(repoRoot, "packages/blueprint/sources.ts")).href;
  write(
    root,
    "blueprints/blueprint.js",
    [
      `import { lightApp, lightModels, workspace } from ${JSON.stringify(sourcesUrl)};`,
      "export default {",
      '  title: "Temp project",',
      "  sources: [",
      "    {",
      '      name: "under",',
      "      run() {",
      "        return {",
      "          nodes: {",
      '            app: { kind: "container", summary: "The app" },',
      '            "app-models": { kind: "group", summary: "App models" },',
      '            repo: { kind: "container", summary: "The repo" },',
      "          },",
      "        };",
      "      },",
      "    },",
      '    lightModels("models", { under: "app-models" }),',
      '    lightApp("app", { under: "app" }),',
      '    workspace(["ws/packages/*"], { under: "repo" }),',
      "  ],",
      "};",
      "",
    ].join("\n"),
  );
  const loadedRun = await captureWarn(async () => await loadBlueprint(root));
  const loaded = loadedRun.value;
  ok("the end-to-end temp project loads a blueprint", loaded.blueprint !== undefined);
  eq("the end-to-end load has no error findings", JSON.stringify(loaded.findings.filter((finding) => finding.severity === "error")), "[]");
  eq(
    "the end-to-end blueprint holds the source nodes under the part's nodes",
    JSON.stringify([
      loaded.blueprint?.nodes["model.user"]?.parent,
      loaded.blueprint?.nodes["model.user"]?.origin.source,
      loaded.blueprint?.nodes["app.view.notes-list"]?.parent,
      loaded.blueprint?.nodes["pkg.a"]?.parent,
    ]),
    '["app-models","light-models","app.views","repo"]',
  );
} finally {
  for (const root of projects) rmSync(root, { recursive: true, force: true });
}

done();
