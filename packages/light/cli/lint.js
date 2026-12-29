/**
 * @file `light lint`: eslint over a project with its own `eslint.config.js`, or light's
 * recommended config when it has none. `--fix` reaches eslint unchanged. eslint skips a kind of
 * file no config names without a word, so TypeScript a project's config leaves out is reported.
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { walkFiles } from "../check/walk.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const CONFIG_NAMES = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs"];

const IGNORES = ["node_modules/**", "dist/**", ".deployed/**", ".light/**", ".data/**"];

const NEEDED = "eslint @stylistic/eslint-plugin eslint-plugin-lit globals";

const NEEDED_FOR_TYPESCRIPT = "typescript-eslint typescript";

const SKIPPED = new Set(IGNORES.map((pattern) => pattern.slice(0, -"/**".length)));

/**
 * The package's `bin` script, from a JSON package file.
 * @param {string} file
 * @param {string} name
 * @returns {string | null}
 */
const binOf = (file, name) => {
  try {
    const pkg = /** @type {{ bin?: string | Record<string, string> }} */ (JSON.parse(readFileSync(file, "utf8")));
    const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[name];
    return typeof bin === "string" ? path.resolve(path.dirname(file), bin) : null;
  } catch {
    return null;
  }
};

/**
 * The eslint script reachable from `dir`, or null.
 * @param {string} dir
 * @returns {string | null}
 */
const eslintIn = (dir) => {
  try {
    const require = createRequire(path.join(dir, "package.json"));
    return binOf(require.resolve("eslint/package.json"), "eslint");
  } catch {
    return null;
  }
};

/**
 * eslint's script: the project's own, else the one beside light.
 * @param {string} projectDir
 * @returns {string | null}
 */
export const eslintPath = (projectDir) => eslintIn(projectDir) ?? eslintIn(HERE);

/**
 * The project's eslint config, or null.
 * @param {string} projectDir
 * @returns {string | null}
 */
const configOf = (projectDir) => {
  for (const name of CONFIG_NAMES) {
    const file = path.join(projectDir, name);
    if (existsSync(file)) return file;
  }
  return null;
};

/**
 * How many of the project's TypeScript files eslint has no config for. A folder the config
 * ignores is left out: a JavaScript file in the same place has no config either.
 * @param {string} projectDir
 * @param {string} script eslint's own script
 * @param {string} config
 * @returns {Promise<number>}
 */
const unlintedTypeScript = async (projectDir, script, config) => {
  const files = walkFiles(projectDir, { extensions: [".ts", ".mts", ".cts"], skipTests: false, prune: (/** @type {string} */ name) => SKIPPED.has(name) }).filter((file) => !/\.d\.[cm]?ts$/.test(file));
  if (files.length === 0) return 0;
  const { ESLint } = /** @type {typeof import("eslint")} */ (await import(pathToFileURL(createRequire(script).resolve("eslint")).href));
  const eslint = new ESLint({ cwd: projectDir, overrideConfigFile: config });
  let count = 0;
  for (const file of files) {
    const absolute = path.resolve(projectDir, file);
    if ((await eslint.calculateConfigForFile(absolute)) !== undefined) continue;
    if ((await eslint.calculateConfigForFile(absolute.replace(/\.[cm]?ts$/, ".js"))) !== undefined) count++;
  }
  return count;
};

/**
 * Run eslint over `projectDir`; answers the exit code.
 * @param {string} projectDir
 * @param {{ fix?: boolean, log?: { error(message: string): void, warn?(message: string): void } }} [options]
 * @returns {Promise<number>}
 */
export const lintProject = async (projectDir, options = {}) => {
  const eslint = eslintPath(projectDir);
  if (eslint === null) {
    options.log?.error(`light lint needs eslint and its config's packages: install them with\n  npm i -D ${NEEDED}`);
    return 1;
  }
  const config = configOf(projectDir);
  /** @type {string[]} */
  const args = [];
  if (config !== null) args.push("--config", config);
  else args.push("--config", path.resolve(HERE, "../eslint/project.js"));
  for (const pattern of IGNORES) args.push("--ignore-pattern", pattern);
  if (options.fix === true) args.push("--fix");
  args.push(".");
  const code = await new Promise((/** @type {(code: number) => void} */ resolve) => {
    const child = spawn(process.execPath, [eslint, ...args], { cwd: projectDir, stdio: "inherit", env: process.env });
    child.on("error", (error) => {
      options.log?.error(`light lint could not start eslint: ${error.message}`);
      resolve(1);
    });
    child.on("close", (exit) => resolve(exit ?? 1));
  });
  if (options.log?.warn === undefined) return code;
  const unlinted = await unlintedTypeScript(projectDir, eslint, config ?? path.resolve(HERE, "../eslint/project.js")).catch(() => 0);
  if (unlinted > 0)
    options.log.warn(
      `${unlinted} TypeScript ${unlinted === 1 ? "file was" : "files were"} not linted: ` +
        (config === null
          ? `install what reads them with\n  npm i -D ${NEEDED_FOR_TYPESCRIPT}`
          : `${path.basename(config)} has no config for them. Add light's to its list, \`import typescript from "@lightstart/light/eslint/typescript.js"\`, and install\n  npm i -D ${NEEDED_FOR_TYPESCRIPT}`),
    );
  return code;
};
