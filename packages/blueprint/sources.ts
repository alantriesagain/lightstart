/**
 * @file Sources that read a Light project's code: its models, an app's controllers, views and
 * models, and a workspace's packages. Node-only.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FieldInput, LinkInput, NodeInput, PartInput, Source, SourceContext } from "./types.ts";

/** Options for `lightModels`. */
export type LightModelsOptions = {
  under?: string;
  prefix?: string;
  name?: string;
  /** Read a string field named after another model (`person`, `personId`) as a reference to it; on by default. */
  inferRefs?: boolean;
};

/** Options for `lightApp`. */
export type LightAppOptions = {
  under?: string;
  prefix?: string;
  models?: boolean;
  modelPrefix?: string;
  name?: string;
};

/** Options for `workspace`. */
export type WorkspaceOptions = {
  under?: string;
  prefix?: string;
  name?: string;
  kind?: "component" | "container";
};

type ModelInfo = {
  name: string;
  schema: Record<string, unknown>;
  file: string;
  summary?: string;
};

type ImportFailure = {
  file: string;
  error: string;
};

type PackageInfo = {
  id: string;
  name: string;
  description?: string;
  file: string;
  dependencies: string[];
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

let lastStamp = 0;
const freshUrl = (path: string): string => {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;
  return `${pathToFileURL(path).href}?t=${lastStamp}`;
};

const moduleDefault = (mod: unknown): unknown => {
  if (isPlainObject(mod) && "default" in mod) return mod["default"];
  return undefined;
};

const sanitize = (value: string): string => {
  const cleaned = value.replace(/[^A-Za-z0-9_.-]/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  return cleaned.length > 0 ? cleaned : "node";
};

const normalizeRel = (path: string): string => {
  const out: string[] = [];
  for (const segment of path.replace(/\\/g, "/").split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0 || out[out.length - 1] === "..") out.push("..");
      else out.pop();
      continue;
    }
    out.push(segment);
  }
  return out.join("/");
};

const dirPrefix = (dir: string): string => {
  const clean = normalizeRel(dir);
  return clean.length > 0 ? `${clean}/` : "";
};

const lastSegment = (path: string): string => {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? "";
};

const stripExtension = (name: string): string => {
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(0, at) : name;
};

const dirOf = (path: string): string => {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/");
};

const resolveRelative = (from: string, specifier: string): string | null => {
  if (!specifier.startsWith(".")) return null;
  const base = dirOf(from);
  return normalizeRel(base.length > 0 ? `${base}/${specifier}` : specifier);
};

const shorten = (text: string): string => {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= 160) return trimmed;
  const end = /[.!?](?=\s|$)/.exec(trimmed);
  return end ? trimmed.slice(0, end.index + 1).trim() : trimmed;
};

const cleanBlock = (block: string): string => {
  const inner = block.replace(/^\/\*\*/, "").replace(/\*\/$/, "");
  const lines = inner
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, "").trim())
    .map((line) => line.replace(/^@file\b\s*/, ""))
    .filter((line) => line.length > 0 && !line.startsWith("@"));
  return shorten(lines.join(" "));
};

const fileSummary = (source: string): string | undefined => {
  const blocks = [...source.matchAll(/\/\*\*[\s\S]*?\*\//g)];
  for (const match of blocks) {
    if (/(?:^|\n|\*)\s*@file\b/.test(match[0])) {
      const text = cleanBlock(match[0]);
      if (text.length > 0) return text;
    }
  }
  const cutoffMatch = /^export\s+(?:type|default)\b/m.exec(source);
  const cutoff = cutoffMatch !== null ? cutoffMatch.index : source.length;
  for (const match of source.matchAll(/^\/\*\*[\s\S]*?\*\//gm)) {
    const index = match.index ?? 0;
    if (index >= cutoff) break;
    const text = cleanBlock(match[0]);
    if (text.length > 0) return text;
  }
  return undefined;
};

const parseImports = (text: string): string[] => {
  const specs: string[] = [];
  const seen = new Set<string>();
  const add = (spec: string): void => {
    if (!seen.has(spec)) {
      seen.add(spec);
      specs.push(spec);
    }
  };
  const fromPattern = /(?:^|\n)[ \t]*(?:import|export)\s+([A-Za-z0-9_$*{},\s]*?)\s*from\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = fromPattern.exec(text)) !== null) {
    const clause = match[1] ?? "";
    if (/^\s*type(?:\s|$)/.test(clause)) continue;
    add(match[2]!);
  }
  const sidePattern = /(?:^|\n)[ \t]*import\s*["']([^"']+)["']/g;
  while ((match = sidePattern.exec(text)) !== null) add(match[1]!);
  return specs;
};

const isSkippedModelFile = (rel: string): boolean => {
  const segments = rel.split("/");
  if (segments.includes("node_modules") || segments.includes("test")) return true;
  const base = lastSegment(rel);
  if (base.includes(".test.")) return true;
  if (base.endsWith(".d.ts")) return true;
  if (base.startsWith("index.")) return true;
  return false;
};

const isTestFile = (rel: string): boolean => {
  const base = lastSegment(rel);
  return base.includes(".test.") || base.endsWith(".d.ts");
};

const collectFiles = (ctx: SourceContext, patterns: string[]): string[] => {
  const found = new Set<string>();
  for (const pattern of patterns) {
    for (const file of ctx.glob(pattern)) found.add(normalizeRel(file));
  }
  return [...found].sort(compare);
};

const readModels = async (
  ctx: SourceContext,
  files: string[],
): Promise<{ models: ModelInfo[]; failures: ImportFailure[] }> => {
  const models: ModelInfo[] = [];
  const failures: ImportFailure[] = [];
  for (const file of files) {
    try {
      const imported: unknown = await import(freshUrl(join(ctx.root, file)));
      const api = moduleDefault(imported);
      if (!isPlainObject(api) || typeof api["name"] !== "string" || !isPlainObject(api["schema"])) continue;
      const summary = fileSummary(ctx.read(file));
      models.push({
        name: api["name"],
        schema: api["schema"],
        file,
        ...(summary !== undefined ? { summary } : {}),
      });
    } catch (error) {
      failures.push({ file, error: errorMessage(error) });
    }
  }
  return { models, failures };
};

const warnFailures = (failures: ImportFailure[]): void => {
  if (failures.length === 0) return;
  const detail = failures.map((failure) => `${failure.file} (${failure.error})`).join(", ");
  console.warn(`[@lightstart/blueprint] skipped ${failures.length} model module${failures.length === 1 ? "" : "s"}: ${detail}`);
};

const targetOf = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string").join("|");
  return "";
};

const fieldsFor = (model: ModelInfo, prefix: string, names: Set<string>, inferRefs: boolean): FieldInput[] => {
  const declared = isPlainObject(model.schema["id"]) ? model.schema["id"] : undefined;
  const idType = declared && typeof declared["$type"] === "string" ? declared["$type"] : "string";
  const fields: FieldInput[] = [{ name: "id", type: idType, key: "pk" }];
  for (const [fieldName, raw] of Object.entries(model.schema)) {
    if (fieldName.startsWith("$") || fieldName === "id" || !isPlainObject(raw)) continue;
    const relationship = typeof raw["relationship"] === "string" ? raw["relationship"] : undefined;
    if (relationship === "belongs" || relationship === "one" || relationship === "many" || relationship === "belongs_many") {
      const target = targetOf(raw["targetModel"]);
      if (relationship === "belongs" || relationship === "one") {
        const field: FieldInput = { name: fieldName, type: `→ ${target}` };
        if (relationship === "belongs") field.key = "fk";
        if (names.has(target)) field.ref = `${prefix}${target}`;
        field.cardinality = "1";
        fields.push(field);
      } else {
        const field: FieldInput = { name: fieldName, type: `→ ${target}[]` };
        if (names.has(target)) field.ref = `${prefix}${target}`;
        field.cardinality = "*";
        fields.push(field);
      }
      continue;
    }
    const type = typeof raw["$type"] === "string" ? raw["$type"] : "any";
    const optional = raw["required"] !== true;
    const named = fieldName.replace(/(_id|Id)$/, "");
    if (inferRefs && type === "string" && named !== model.name && names.has(named)) {
      fields.push({ name: fieldName, type: `→ ${named}${optional ? "?" : ""}`, ref: `${prefix}${named}`, cardinality: optional ? "0..1" : "1", note: "inferred from the field's name" });
      continue;
    }
    fields.push({ name: fieldName, type: optional ? `${type}?` : type });
  }
  return fields;
};

const modelNodes = (models: ModelInfo[], prefix: string, parent: string | undefined, inferRefs = true): Record<string, NodeInput> => {
  const names = new Set(models.map((model) => model.name));
  const sorted = [...models].sort((a, b) => compare(`${prefix}${a.name}`, `${prefix}${b.name}`) || compare(a.file, b.file));
  const nodes: Record<string, NodeInput> = {};
  for (const model of sorted) {
    const id = `${prefix}${model.name}`;
    if (id in nodes) continue;
    const store = typeof model.schema["$store"] === "string" ? model.schema["$store"] : undefined;
    const tags = ["model", ...(store !== undefined ? [`store:${store}`] : [])];
    nodes[id] = {
      kind: "entity",
      name: model.name,
      ...(model.summary !== undefined ? { summary: model.summary } : {}),
      ...(parent !== undefined ? { parent } : {}),
      source: [model.file],
      tags,
      fields: fieldsFor(model, prefix, names, inferRefs),
    };
  }
  return nodes;
};

const sortedNodes = (nodes: Record<string, NodeInput>): Record<string, NodeInput> => {
  const out: Record<string, NodeInput> = {};
  for (const id of Object.keys(nodes).sort(compare)) out[id] = nodes[id]!;
  return out;
};

const sortedLinks = (links: LinkInput[]): LinkInput[] => {
  return [...links].sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) || compare(a.kind ?? "", b.kind ?? "") || compare(a.label ?? "", b.label ?? ""));
};

/**
 * A source that reads the Light models under a folder as entity nodes: each model becomes a node
 * with its schema's fields and its relationships pointing at the other models read.
 *
 * @param dir The folder holding the model modules, relative to the project root.
 * @param options Under-parent, id prefix (default `model.`) and source name (default `light-models`).
 * @returns The source.
 */
export const lightModels = (dir: string, options: LightModelsOptions = {}): Source => ({
  name: options.name ?? "light-models",
  async run(ctx: SourceContext): Promise<PartInput> {
    const prefixDir = dirPrefix(dir);
    const files = collectFiles(ctx, [`${prefixDir}**/*.ts`, `${prefixDir}**/*.js`]).filter((file) => !isSkippedModelFile(file));
    const { models, failures } = await readModels(ctx, files);
    warnFailures(failures);
    const prefix = options.prefix ?? "model.";
    return { nodes: modelNodes(models, prefix, options.under, options.inferRefs ?? true) };
  },
});

const lookupRel = (map: Map<string, string>, rel: string): string | undefined => {
  const exact = map.get(rel);
  if (exact !== undefined) return exact;
  const stem = stripExtension(rel);
  for (const extension of [".ts", ".js", ".tsx", ".jsx"]) {
    const found = map.get(stem + extension);
    if (found !== undefined) return found;
  }
  return undefined;
};

const modelNameFromSpecifier = (specifier: string): string | null => {
  const clean = specifier.split("?")[0]!.replace(/\\/g, "/");
  if (!/(?:^|\/)models\//.test(clean)) return null;
  const base = stripExtension(lastSegment(clean));
  return base.length > 0 ? base : null;
};

/**
 * A source that reads a Light app's controllers, views and models into groups with component and
 * entity nodes, and links each view to the controllers it imports or syncs, each controller to
 * the controllers and models it imports.
 *
 * @param dir The app folder, relative to the project root.
 * @param options Under-parent, id prefix (default under or `app`, then `.`), whether models are
 * read (default true), the model id prefix (default `model.`) and source name (default `light-app`).
 * @returns The source.
 */
export const lightApp = (dir: string, options: LightAppOptions = {}): Source => ({
  name: options.name ?? "light-app",
  async run(ctx: SourceContext): Promise<PartInput> {
    const prefix = options.prefix ?? `${options.under ?? "app"}.`;
    const base = dirPrefix(dir);
    const includeModels = options.models !== false;
    const modelPrefix = options.modelPrefix ?? "model.";

    const controllerFiles = collectFiles(ctx, [`${base}src/controllers/*.ts`, `${base}src/controllers/*.js`]).filter((file) => !isTestFile(file));
    const viewFiles = collectFiles(ctx, [`${base}src/views/*.ts`, `${base}src/views/*.js`]).filter((file) => !isTestFile(file));
    const modelFiles = includeModels
      ? collectFiles(ctx, [`${base}src/models/*.ts`, `${base}src/models/*.js`]).filter((file) => !isSkippedModelFile(file))
      : [];

    const nodes: Record<string, NodeInput> = {};
    nodes[`${prefix}controllers`] = {
      kind: "group",
      name: "Controllers",
      ...(options.under !== undefined ? { parent: options.under } : {}),
    };
    nodes[`${prefix}views`] = {
      kind: "group",
      name: "Views",
      ...(options.under !== undefined ? { parent: options.under } : {}),
    };

    const controllersByRel = new Map<string, string>();
    const controllersByName = new Map<string, string>();
    for (const file of controllerFiles) {
      const baseName = stripExtension(lastSegment(file));
      const safe = sanitize(baseName);
      const id = `${prefix}controller.${safe}`;
      const summary = fileSummary(ctx.read(file));
      nodes[id] = {
        kind: "component",
        name: baseName,
        ...(summary !== undefined ? { summary } : {}),
        parent: `${prefix}controllers`,
        source: [file],
        tags: ["controller"],
      };
      controllersByRel.set(file, id);
      controllersByName.set(baseName, id);
      controllersByName.set(safe, id);
    }

    const viewsByRel = new Map<string, string>();
    for (const file of viewFiles) {
      const baseName = stripExtension(lastSegment(file));
      const safe = sanitize(baseName);
      const id = `${prefix}view.${safe}`;
      const summary = fileSummary(ctx.read(file));
      nodes[id] = {
        kind: "component",
        name: baseName,
        ...(summary !== undefined ? { summary } : {}),
        parent: `${prefix}views`,
        source: [file],
        tags: ["view"],
      };
      viewsByRel.set(file, id);
    }

    const modelByRel = new Map<string, string>();
    const modelByName = new Map<string, string>();
    const modelByBase = new Map<string, string>();
    if (includeModels) {
      const { models, failures } = await readModels(ctx, modelFiles);
      warnFailures(failures);
      if (models.length > 0) {
        nodes[`${prefix}models`] = {
          kind: "group",
          name: "Models",
          ...(options.under !== undefined ? { parent: options.under } : {}),
        };
        const built = modelNodes(models, modelPrefix, `${prefix}models`);
        for (const [id, node] of Object.entries(built)) nodes[id] = node;
        for (const model of models) {
          const id = `${modelPrefix}${model.name}`;
          if (!(id in built)) continue;
          modelByRel.set(model.file, id);
          modelByName.set(model.name, id);
          modelByBase.set(stripExtension(lastSegment(model.file)), id);
        }
      }
    }

    const modelsDir = `${base}src/models/`;
    const resolveModel = (specifier: string, fromRel: string): string | null => {
      const resolved = resolveRelative(fromRel, specifier);
      if (!includeModels) {
        const name = modelNameFromSpecifier(specifier);
        return name !== null ? `${modelPrefix}${sanitize(name)}` : null;
      }
      if (resolved !== null) {
        const exact = lookupRel(modelByRel, resolved);
        if (exact !== undefined) return exact;
      }
      const named = modelNameFromSpecifier(specifier);
      if (named !== null) {
        const safe = sanitize(named);
        const fromName = modelByName.get(named) ?? modelByName.get(safe);
        if (fromName !== undefined) return fromName;
        const fromBase = modelByBase.get(named) ?? modelByBase.get(safe);
        if (fromBase !== undefined) return fromBase;
        return null;
      }
      if (resolved !== null && resolved.startsWith(modelsDir)) {
        const baseName = stripExtension(lastSegment(resolved));
        return modelByBase.get(baseName) ?? null;
      }
      return null;
    };

    const links: LinkInput[] = [];
    const taken = new Set<string>();
    const addLink = (link: LinkInput): void => {
      const key = `${link.from}\u0000${link.to}`;
      if (taken.has(key)) return;
      taken.add(key);
      links.push(link);
    };

    for (const file of controllerFiles) {
      const from = controllersByRel.get(file)!;
      const text = ctx.read(file);
      for (const specifier of parseImports(text)) {
        const resolved = resolveRelative(file, specifier);
        if (resolved !== null) {
          const controller = lookupRel(controllersByRel, resolved);
          if (controller !== undefined && controller !== from) {
            addLink({ from, to: controller, label: "uses" });
          }
        }
        const model = resolveModel(specifier, file);
        if (model !== null) addLink({ from, to: model, kind: "reads", label: "model" });
      }
    }

    for (const file of viewFiles) {
      const from = viewsByRel.get(file)!;
      const text = ctx.read(file);
      for (const specifier of parseImports(text)) {
        const resolved = resolveRelative(file, specifier);
        if (resolved === null) continue;
        const controller = lookupRel(controllersByRel, resolved);
        if (controller !== undefined) addLink({ from, to: controller, label: "uses" });
      }
      const syncPattern = /sync\s*:\s*["']([^"']+)["']/g;
      let match: RegExpExecArray | null;
      while ((match = syncPattern.exec(text)) !== null) {
        const name = match[1]!;
        const controller = controllersByName.get(name) ?? controllersByName.get(sanitize(name));
        if (controller !== undefined) addLink({ from, to: controller, label: "sync" });
      }
    }

    return { nodes: sortedNodes(nodes), links: sortedLinks(links) };
  },
});

const collectDependencyNames = (value: unknown): string[] => {
  if (!isPlainObject(value)) return [];
  return Object.keys(value).sort(compare);
};

/**
 * A source that reads the packages matched by the globs, each holding a `package.json`, into
 * nodes and links every matched package that another names in its dependencies or devDependencies.
 *
 * @param globs Folder globs relative to the project root, such as `packages/*`.
 * @param options Under-parent, id prefix (default `pkg.`), kind (default `component`) and source
 * name (default `workspace`).
 * @returns The source.
 */
export const workspace = (globs: string[], options: WorkspaceOptions = {}): Source => ({
  name: options.name ?? "workspace",
  async run(ctx: SourceContext): Promise<PartInput> {
    const prefix = options.prefix ?? "pkg.";
    const kind = options.kind ?? "component";
    const manifestFiles = new Set<string>();
    for (const raw of globs) {
      const glob = raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
      if (glob.length === 0) continue;
      const pattern = glob.endsWith("package.json") ? glob : `${glob}/package.json`;
      for (const file of ctx.glob(pattern)) manifestFiles.add(normalizeRel(file));
      if (!glob.endsWith("package.json")) {
        for (const entry of ctx.glob(glob)) {
          const dir = normalizeRel(entry);
          if (dir.length > 0 && ctx.exists(`${dir}/package.json`)) manifestFiles.add(`${dir}/package.json`);
        }
      }
    }

    const packages: PackageInfo[] = [];
    const files = [...manifestFiles].sort(compare);
    for (const file of files) {
      let value: unknown;
      try {
        value = ctx.readJson(file);
      } catch {
        continue;
      }
      if (!isPlainObject(value) || typeof value["name"] !== "string") continue;
      const folder = dirOf(file);
      const base = lastSegment(folder);
      const id = `${prefix}${sanitize(base)}`;
      if (packages.some((pkg) => pkg.id === id)) continue;
      const description = typeof value["description"] === "string" ? value["description"] : undefined;
      const dependencies = [
        ...new Set([...collectDependencyNames(value["dependencies"]), ...collectDependencyNames(value["devDependencies"])]),
      ].sort(compare);
      packages.push({
        id,
        name: value["name"],
        ...(description !== undefined ? { description } : {}),
        file,
        dependencies,
      });
    }

    const byId = new Map(packages.map((pkg) => [pkg.id, pkg]));
    const byName = new Map<string, PackageInfo>();
    for (const pkg of [...packages].sort((a, b) => compare(a.id, b.id))) {
      if (!byName.has(pkg.name)) byName.set(pkg.name, pkg);
    }

    const nodes: Record<string, NodeInput> = {};
    for (const pkg of packages) {
      nodes[pkg.id] = {
        kind,
        name: pkg.name,
        ...(pkg.description !== undefined ? { summary: pkg.description } : {}),
        tech: "package",
        source: [pkg.file],
        ...(options.under !== undefined ? { parent: options.under } : {}),
      };
    }

    const links: LinkInput[] = [];
    const taken = new Set<string>();
    for (const id of [...byId.keys()].sort(compare)) {
      const pkg = byId.get(id)!;
      for (const dependency of pkg.dependencies) {
        const target = byName.get(dependency);
        if (target === undefined || target.id === pkg.id) continue;
        const key = `${pkg.id}\u0000${target.id}`;
        if (taken.has(key)) continue;
        taken.add(key);
        links.push({ from: pkg.id, to: target.id, kind: "depends" });
      }
    }

    return { nodes: sortedNodes(nodes), links: sortedLinks(links) };
  },
});
