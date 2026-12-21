/**
 * @file Pack every public package. Each package is staged into its `dist` by the shared stage,
 * then `pnpm pack` runs there so `workspace:*` dependencies become the version the tarball
 * declares. The tarballs land in `.release/`, and the packed package.json is checked for any
 * `workspace:` left over. With `--base-url <url>` or `--release`, every `@lightstart/*`
 * dependency in the packed package.json becomes a URL under that base instead of a registry
 * version. `packAll()` answers the tarballs; `node scripts/release/pack.js` packs everything and
 * prints them.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stage } from "./stage.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RELEASE = join(ROOT, ".release");
const DEP_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];
const GITHUB_RELEASES = "https://github.com/alantriesagain/lightstart/releases/download";

/**
 * Every package folder of the workspace, public or private, in name order.
 * @returns {string[]}
 */
const packageDirs = () => readdirSync(join(ROOT, "packages"))
  .map((name) => join(ROOT, "packages", name))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .sort();

/**
 * Every public package folder of the workspace, in name order.
 * @returns {string[]}
 */
export const publicPackages = () => packageDirs().filter((dir) => {
  const manifest = /** @type {{ private?: boolean }} */ (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));
  return manifest.private !== true;
});

/**
 * The tarball file name `pnpm pack` writes for a staged manifest.
 * @param {{ name?: unknown, version?: unknown }} manifest
 * @returns {string}
 */
export const tarballFileName = (manifest) => `${String(manifest.name).replace(/^@/, "").replace("/", "-")}-${String(manifest.version)}.tgz`;

/**
 * The tarball `pnpm pack` writes for a staged manifest.
 * @param {{ name?: unknown, version?: unknown }} manifest
 * @returns {string}
 */
export const tarballOf = (manifest) => join(RELEASE, tarballFileName(manifest));

/**
 * A base URL without trailing slashes.
 * @param {string} baseUrl
 * @returns {string}
 */
export const normalizeBaseUrl = (baseUrl) => {
  const base = baseUrl.replace(/\/+$/, "");
  if (base === "") throw new Error("base URL must not be empty");
  return base;
};

/**
 * The public packages' versions, and the names of the private ones.
 * @returns {{ versions: Record<string, string>, privateNames: Set<string> }}
 */
export const packageRegistry = () => {
  /** @type {Record<string, string>} */
  const versions = {};
  /** @type {Set<string>} */
  const privateNames = new Set();
  for (const dir of packageDirs()) {
    const manifest = /** @type {{ name?: unknown, version?: unknown, private?: boolean }} */ (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));
    const name = String(manifest.name);
    if (manifest.private === true) privateNames.add(name);
    else versions[name] = String(manifest.version);
  }
  return { versions, privateNames };
};

/**
 * Rewrite every `@lightstart/*` dependency in a manifest to its release tarball URL.
 * Third-party dependencies are left as they are.
 * @param {Record<string, unknown>} manifest
 * @param {string} baseUrl
 * @param {Record<string, string>} versions The public packages' versions by name.
 * @returns {Record<string, unknown>}
 */
export const rewriteDependencyUrls = (manifest, baseUrl, versions) => {
  const base = normalizeBaseUrl(baseUrl);
  const rewritten = { ...manifest };
  for (const field of DEP_FIELDS) {
    const deps = manifest[field];
    if (deps === undefined || deps === null || typeof deps !== "object") continue;
    /** @type {Record<string, unknown>} */
    const next = {};
    for (const [name, spec] of Object.entries(/** @type {Record<string, unknown>} */ (deps))) {
      if (!name.startsWith("@lightstart/")) {
        next[name] = spec;
        continue;
      }
      const version = versions[name];
      if (version === undefined) throw new Error(`${String(manifest.name)} depends on ${name}, which is not a public package`);
      next[name] = `${base}/${tarballFileName({ name, version })}`;
    }
    rewritten[field] = next;
  }
  return rewritten;
};

/**
 * Check a packed manifest for leftover `workspace:` specs, and in URL mode for any
 * `@lightstart/*` dependency that is not a release URL or names a private package.
 * @param {Record<string, unknown>} packed
 * @param {{ baseUrl?: string, versions?: Record<string, string>, privateNames?: Set<string> }} [options]
 * @returns {void}
 */
export const checkPackedManifest = (packed, options = {}) => {
  const name = String(packed.name);
  const base = options.baseUrl === undefined ? undefined : normalizeBaseUrl(options.baseUrl);
  for (const field of DEP_FIELDS) {
    const deps = packed[field];
    if (deps === undefined || deps === null || typeof deps !== "object") continue;
    for (const [dep, spec] of Object.entries(/** @type {Record<string, unknown>} */ (deps))) {
      const value = String(spec);
      if (value.includes("workspace:")) throw new Error(`${name} keeps ${dep}: ${value} in its tarball`);
      if (base === undefined || !dep.startsWith("@lightstart/")) continue;
      if (options.privateNames?.has(dep) === true) throw new Error(`${name} depends on private package ${dep} in its tarball`);
      if (options.versions?.[dep] === undefined) throw new Error(`${name} depends on @lightstart package ${dep}, which is not public in its tarball`);
      if (!value.startsWith(`${base}/`)) throw new Error(`${name} leaves ${dep}: ${value} without a release URL in its tarball`);
    }
  }
};

/**
 * The release URL for the shared version of the public packages.
 * @returns {string}
 */
export const releaseBaseUrl = () => {
  /** @type {Map<string, string[]>} */
  const byVersion = new Map();
  for (const dir of publicPackages()) {
    const manifest = /** @type {{ name?: unknown, version?: unknown }} */ (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));
    const version = String(manifest.version);
    const list = byVersion.get(version) ?? [];
    list.push(String(manifest.name));
    byVersion.set(version, list);
  }
  if (byVersion.size !== 1) {
    const detail = [...byVersion].map(([version, names]) => `${version} (${names.join(", ")})`).join("; ");
    throw new Error(`public packages must share one version to make a release tag, found ${String(byVersion.size)}: ${detail}`);
  }
  const version = [...byVersion.keys()][0];
  return `${GITHUB_RELEASES}/v${version}`;
};

/**
 * The package.json inside a tarball.
 * @param {string} tarball
 * @returns {Record<string, unknown>}
 */
export const packedManifest = (tarball) => /** @type {Record<string, unknown>} */ (JSON.parse(execFileSync("tar", ["-xOzf", tarball, "package/package.json"], { encoding: "utf8" })));

/**
 * Pack a staged folder, with its own node_modules linked so pnpm can resolve `workspace:*`.
 * @param {string} dir
 * @returns {void}
 */
const packStaged = (dir) => {
  const modules = join(dir, "node_modules");
  const linked = existsSync(join(dirname(dir), "node_modules"));
  if (linked && !existsSync(modules)) symlinkSync("../node_modules", modules, "dir");
  try {
    execFileSync("pnpm", ["pack", "--pack-destination", RELEASE], { cwd: dir, stdio: "inherit" });
  } finally {
    if (linked && existsSync(modules)) rmSync(modules, { recursive: true, force: true });
  }
};

/**
 * Stage and pack the given package folders, checking each tarball's package.json.
 * @param {string[]} dirs
 * @param {{ baseUrl?: string }} [options]
 * @returns {string[]} The tarballs, in the given order.
 */
export const packDirs = (dirs, options = {}) => {
  mkdirSync(RELEASE, { recursive: true });
  const baseUrl = options.baseUrl === undefined ? undefined : normalizeBaseUrl(options.baseUrl);
  const registry = baseUrl === undefined ? { versions: {}, privateNames: new Set() } : packageRegistry();
  const tarballs = [];
  for (const dir of dirs) {
    const { dir: staged, manifest } = stage(dir);
    if (baseUrl !== undefined) {
      const rewritten = rewriteDependencyUrls(manifest, baseUrl, registry.versions);
      writeFileSync(join(staged, "package.json"), `${JSON.stringify(rewritten, null, 2)}\n`);
    }
    packStaged(staged);
    const tarball = tarballOf(manifest);
    if (!existsSync(tarball)) throw new Error(`pnpm pack wrote no ${tarball}`);
    checkPackedManifest(packedManifest(tarball), { baseUrl, versions: registry.versions, privateNames: registry.privateNames });
    tarballs.push(tarball);
  }
  return tarballs;
};

/**
 * Stage and pack every public package.
 * @param {{ baseUrl?: string }} [options]
 * @returns {string[]} The tarballs, in package order.
 */
export const packAll = (options = {}) => packDirs(publicPackages(), options);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  /** @type {string | undefined} */
  let baseUrl;
  let release = false;
  const dirs = [];
  /** @param {string} message @returns {never} */
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--base-url") {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) fail("--base-url needs a URL");
      baseUrl = value;
      index += 1;
    } else if (arg === "--release") release = true;
    else if (arg.startsWith("-")) fail(`unknown option ${arg}`);
    else dirs.push(resolve(process.cwd(), arg));
  }
  if (release && baseUrl !== undefined) fail("use either --release or --base-url, not both");
  try {
    if (release) baseUrl = releaseBaseUrl();
    let tarballs;
    if (baseUrl !== undefined) {
      if (dirs.length > 0) fail("--base-url and --release pack every public package; do not name folders");
      tarballs = packAll({ baseUrl });
    } else tarballs = dirs.length > 0 ? packDirs(dirs) : packAll();
    for (const tarball of tarballs) console.log(tarball);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
