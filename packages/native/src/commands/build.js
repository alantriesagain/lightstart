/**
 * @file `light build`: the app's prepare steps, then scriptc builds its entry (`native.entry`, with the
 * FFI manifests `native.ffi` names) into the app's dist/. The symbol table is kept unless `--strip` asks for it,
 * so a crash's backtrace can name functions.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { resolveAppFfi } from "../ffi.js";
import { prepare, prepareProject } from "../prepare.js";
import { exec } from "../run.js";
import { scriptcPath } from "@lightstart/light/native/scriptc.js";
import { Member, memberByName } from "../workspace.js";

/**
 * The binary's name: `native.binary`, else the app's folder name.
 * @param {Member} app
 * @returns {string}
 */
export const binaryOf = (app) => String(app.config.binary ?? basename(app.dir));

/**
 * The binary's path inside the app's dist/.
 * @param {Member} app
 * @returns {string}
 */
export const binaryPath = (app) => join(app.dir, "dist", binaryOf(app));

/**
 * The dev binary's path inside the app's dist/dev/.
 * @param {Member} app
 * @returns {string}
 */
export const devBinaryPath = (app) => join(app.dir, "dist", "dev", binaryOf(app));

/** The scriptc target names a cross build takes to their SCRIPTC_TARGET triples. @type {Record<string, string>} */
const TARGETS = {
  "linux-x64-musl": "x86_64-linux-musl",
  "linux-arm64-musl": "aarch64-linux-musl",
};

/**
 * The compiler triple for a target name (or a triple already spelled out). A cross build links
 * statically with zig, so only the musl targets are accepted.
 * @param {string} target
 * @returns {string}
 */
export const targetTriple = (target) => {
  const triple = TARGETS[target] ?? target;
  if (!/^(x86_64|aarch64)-linux-musl$/.test(triple)) throw new Error("unknown target " + target + " (known: " + Object.keys(TARGETS).join(", ") + ")");
  return triple;
};

/**
 * A target's binary path inside the app's dist/<target>/.
 * @param {Member} app
 * @param {string} target
 * @returns {string}
 */
export const targetBinaryPath = (app, target) => join(app.dir, "dist", target, binaryOf(app));

/**
 * The app's FFI manifest with the libraries the cross build made for `target`. The archive
 * manifests name `native/out/<lib>.a`; a target's build writes `native/out/<triple>/<lib>.a`.
 * @param {Member} app
 * @param {string} manifest
 * @param {string} triple
 * @param {string} target The target as asked for, naming the folder under dist/.
 * @returns {string}
 */
const targetManifest = (app, manifest, triple, target) => {
  const raw = JSON.parse(readFileSync(manifest, "utf8"));
  if (Array.isArray(raw.libraries)) {
    const libraries = /** @type {string[]} */ (raw.libraries);
    raw.libraries = libraries.map((lib) => {
      if (typeof lib !== "string") return lib;
      const abs = resolve(dirname(manifest), lib);
      if (basename(dirname(abs)) !== "out") return lib;
      const built = join(dirname(abs), triple, basename(abs));
      if (!existsSync(built)) throw new Error(app.name + ": the target build made no " + built + " (does its native/build.sh use LIGHT_TARGET?)");
      return built;
    });
  }
  const out = join(app.dir, "dist", target, "ffi.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(raw) + "\n");
  return out;
};

/**
 * @typedef {object} BuildOptions
 * @property {boolean} [strip]
 * @property {boolean} [dev]
 * @property {string} [target] A scriptc target name (`linux-x64-musl`) or triple.
 */

/**
 * @param {Member} app
 * @param {string} scriptc
 * @param {(env?: NodeJS.ProcessEnv) => Promise<void>} before
 * @param {BuildOptions} [options]
 * @returns {Promise<string>}
 */
const buildTarget = async (app, scriptc, before, options = {}) => {
  const entry = app.config.entry;
  if (typeof entry !== "string") throw new Error(app.name + ": package.json has no native.entry");
  const target = options.target === undefined ? null : targetTriple(options.target);
  const env = target === null ? undefined : { ...process.env, SCRIPTC_TARGET: target, SCRIPTC_CC: "zigcc", LIGHT_TARGET: target };
  await before(env);
  const dev = options.dev === true;
  const out = dev ? devBinaryPath(app) : target === null ? binaryPath(app) : targetBinaryPath(app, String(options.target));
  mkdirSync(dirname(out), { recursive: true });
  const flags = ["build", entry];
  const manifest = resolveAppFfi(app);
  if (manifest !== null) flags.push("--ffi", target === null ? manifest : targetManifest(app, manifest, target, String(options.target)));
  if (dev) flags.push("--optimization", "dev");
  flags.push("-o", out, "--no-keep-llvm");
  if (options.strip === true) flags.push("--strip");
  if (target !== null) flags.push("--static");
  const code = await exec(scriptc, flags, { cwd: app.dir, env });
  if (code !== 0) throw new Error(app.name + ": the build failed");
  if (target !== null) {
    const plugins = join(app.dir, "dist", "plugins");
    if (existsSync(plugins)) cpSync(plugins, join(dirname(out), "plugins"), { recursive: true });
  }
  return out;
};

/**
 * Build `app`; answers the binary's path.
 * @param {string} root
 * @param {Member} app
 * @param {BuildOptions} [options]
 * @returns {Promise<string>}
 */
export const buildApp = async (root, app, options = {}) => buildTarget(app, scriptcPath(root), (env) => prepare(root, app, "build", env), options);

/**
 * Build a project with its own compiler; answers the binary's path.
 * @param {import("../project.js").Project} project
 * @param {BuildOptions} [options]
 * @returns {Promise<string>}
 */
export const buildProject = async (project, options = {}) => buildTarget(project, scriptcPath(project.dir), (env) => prepareProject(project, "build", env), options);

/**
 * @param {string[]} args
 * @param {string} root
 * @returns {Promise<number>}
 */
export const run = async (args, root) => {
  if (args.length === 0) throw new Error("usage: light build [--strip] [--target <name>]");
  const at = args.indexOf("--target");
  const target = at === -1 ? undefined : args[at + 1];
  console.log(await buildApp(root, memberByName(root, args[0]), { strip: args.includes("--strip"), ...(target === undefined ? {} : { target }) }));
  return 0;
};
