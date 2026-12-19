/**
 * @file Blueprint templates: the folders under `templates/`, each a complete `blueprints/` folder
 * a project starts from, copied verbatim into the project. Node-only.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const templatesDir = (): string => fileURLToPath(new URL("./templates", import.meta.url));

/**
 * The names of the blueprint templates the package ships.
 *
 * @returns The template names, sorted.
 */
export const templateNames = (): string[] =>
  readdirSync(templatesDir(), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort(compare);

/**
 * Copy one template into a project's `blueprints/` folder. It refuses to replace an existing
 * `blueprints/blueprint.ts` or `blueprints/blueprint.js` unless `force` is set.
 *
 * @param projectDir The project folder.
 * @param name The template name, one of `templateNames()`.
 * @param options Whether to replace an existing blueprint config.
 */
export const copyTemplate = (projectDir: string, name: string, options: { force?: boolean } = {}): void => {
  const names = templateNames();
  if (!names.includes(name)) {
    throw new Error(`unknown blueprint template "${name}"; templates: ${names.join(", ")}`);
  }
  const blueprints = join(projectDir, "blueprints");
  const hasConfig = ["blueprint.ts", "blueprint.js"].some((file) => existsSync(join(blueprints, file)));
  if (hasConfig && !(options.force ?? false)) {
    throw new Error("blueprints/blueprint.ts or blueprints/blueprint.js already exists; pass --force to replace it");
  }
  mkdirSync(blueprints, { recursive: true });
  if (hasConfig) {
    rmSync(join(blueprints, "blueprint.ts"), { force: true });
    rmSync(join(blueprints, "blueprint.js"), { force: true });
  }
  cpSync(join(templatesDir(), name), blueprints, { recursive: true, force: true });
};
