/**
 * @file Loading a project's blueprint from disk: the config, its sources and parts, notes, then
 * merging and checking them. Node-only.
 */
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { mergeParts } from "./merge.ts";
import { validateBlueprint } from "./validate.ts";
import type { BlueprintConfig, Finding, LoadResult, Origin, PartInput, Source, SourceContext } from "./types.ts";

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isSource = (value: unknown): value is Source =>
  isPlainObject(value) && typeof value["name"] === "string" && typeof value["run"] === "function";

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

const toProjectPath = (projectDir: string, path: string): string => relative(projectDir, path).split(sep).join("/");

const resolveProject = (projectDir: string, path: string): string => (isAbsolute(path) ? path : join(projectDir, path));

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const readEntries = (dir: string): Dirent[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name));
  } catch {
    return [];
  }
};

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
      for (const entry of readEntries(dirAbs)) {
        if (!entry.isDirectory() || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        const full = join(dirAbs, entry.name);
        walk(full, dirRel ? `${dirRel}/${entry.name}` : entry.name, index);
      }
      return;
    }
    if (segment.includes("*")) {
      const match = new RegExp(`^${segment.split("*").map(escapeRegExp).join("[^/]*")}$`);
      for (const entry of readEntries(dirAbs)) {
        if (!match.test(entry.name)) continue;
        const full = join(dirAbs, entry.name);
        const nextRel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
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

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The project a blueprint command works on: the nearest folder at or above `from` holding a
 * `package.json`, so a command run inside `blueprints/` still finds the project. A folder with none
 * above it answers itself.
 *
 * @param from The folder the command runs in.
 * @returns The project folder.
 */
export const projectRoot = (from: string): string => {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) return dir;
    if (dirname(dir) === dir) return from;
  }
};

/**
 * A project's blueprint folder.
 *
 * @param projectDir The project folder.
 * @returns The `blueprints/` folder.
 */
export const blueprintsDir = (projectDir: string): string => join(projectDir, "blueprints");

/**
 * Load a project's blueprint: its config, sources, parts and notes, merged into one model and
 * checked against the rules. A load error answers findings and no blueprint.
 *
 * @param projectDir The project folder.
 * @returns The blueprint when it could be merged, and every merge and validation finding.
 */
export const loadBlueprint = async (projectDir: string): Promise<LoadResult> => {
  const findings: Finding[] = [];
  const loadError = (message: string, at?: string): void => {
    findings.push({ rule: "load", severity: "error", message, ...(at !== undefined ? { at } : {}) });
  };
  const dir = blueprintsDir(projectDir);
  const tsConfig = join(dir, "blueprint.ts");
  const jsConfig = join(dir, "blueprint.js");
  const hasTs = existsSync(tsConfig);
  const hasJs = existsSync(jsConfig);
  if (hasTs && hasJs) {
    loadError("both blueprints/blueprint.ts and blueprints/blueprint.js exist; keep one", "blueprints/blueprint.ts");
    return { findings };
  }
  if (!hasTs && !hasJs) {
    loadError("no blueprint config under blueprints/ (expected blueprint.ts or blueprint.js)", "blueprints/blueprint.ts");
    return { findings };
  }
  const configPath = hasTs ? tsConfig : jsConfig;
  const configRel = toProjectPath(projectDir, configPath);
  let configModule: unknown;
  try {
    configModule = await import(freshUrl(configPath));
  } catch (error) {
    loadError(`could not import ${configRel}: ${errorMessage(error)}`, configRel);
    return { findings };
  }
  const configValue = moduleDefault(configModule);
  if (!isPlainObject(configValue)) {
    loadError(`${configRel} must default-export an object`, configRel);
    return { findings };
  }
  const config = configValue as unknown as BlueprintConfig;

  const parts: Array<{ origin: Origin; part: PartInput }> = [];

  const context: SourceContext = {
    root: projectDir,
    glob: (pattern: string): string[] => globFiles(projectDir, pattern),
    exists: (path: string): boolean => existsSync(resolveProject(projectDir, path)),
    read: (path: string): string => readFileSync(resolveProject(projectDir, path), "utf8"),
    readJson: (path: string): unknown => JSON.parse(readFileSync(resolveProject(projectDir, path), "utf8")) as unknown,
  };

  const sources = Array.isArray(config.sources) ? config.sources : [];
  for (const entry of sources) {
    let source: Source | null = null;
    let origin: Origin = { file: configRel };
    if (typeof entry === "string") {
      const modulePath = join(dir, entry);
      const moduleRel = toProjectPath(projectDir, modulePath);
      try {
        const imported: unknown = await import(freshUrl(modulePath));
        const candidate = moduleDefault(imported);
        if (!isSource(candidate)) {
          loadError(`source ${moduleRel} must default-export a source`, moduleRel);
          continue;
        }
        source = candidate;
        origin = { file: moduleRel, source: candidate.name };
      } catch (error) {
        loadError(`could not import source ${moduleRel}: ${errorMessage(error)}`, moduleRel);
        continue;
      }
    } else if (isSource(entry)) {
      source = entry;
      origin = { file: configRel, source: entry.name };
    } else {
      loadError(`${configRel} has a source that is not a source or a module path`, configRel);
      continue;
    }
    try {
      const value: unknown = await source.run(context);
      if (!isPlainObject(value)) {
        loadError(`source "${source.name}" did not answer a part object`, origin.file);
        continue;
      }
      parts.push({ origin, part: value as unknown as PartInput });
    } catch (error) {
      loadError(`source "${source.name}" failed: ${errorMessage(error)}`, origin.file);
    }
  }

  const configuredParts = config.parts === undefined ? ["model/**/*.ts", "model/**/*.js"] : Array.isArray(config.parts) ? config.parts : [config.parts];
  const partFiles = new Set<string>();
  for (const pattern of configuredParts) {
    if (typeof pattern !== "string") continue;
    for (const rel of globFiles(dir, pattern)) partFiles.add(rel);
  }
  for (const rel of [...partFiles].sort(compare)) {
    const abs = join(dir, rel);
    const projectRel = toProjectPath(projectDir, abs);
    try {
      const imported: unknown = await import(freshUrl(abs));
      const candidate = moduleDefault(imported);
      if (!isPlainObject(candidate)) {
        loadError(`part ${projectRel} must default-export an object`, projectRel);
        continue;
      }
      parts.push({ origin: { file: projectRel }, part: candidate as unknown as PartInput });
    } catch (error) {
      loadError(`could not import part ${projectRel}: ${errorMessage(error)}`, projectRel);
    }
  }

  const notes: Record<string, string> = {};
  const notesDir = join(dir, "notes");
  if (isDir(notesDir)) {
    for (const entry of readEntries(notesDir)) {
      if (!entry.name.endsWith(".md")) continue;
      const full = join(notesDir, entry.name);
      if (!isFile(full)) continue;
      notes[entry.name.slice(0, -3)] = readFileSync(full, "utf8");
    }
  }

  const merged = mergeParts(config, parts, notes);
  const validation = validateBlueprint(merged.blueprint, {
    exists: (path: string): boolean => existsSync(resolveProject(projectDir, path)),
  });
  return { blueprint: merged.blueprint, findings: [...findings, ...merged.findings, ...validation] };
};
