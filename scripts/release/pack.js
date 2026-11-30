/**
 * @file Pack every public package. Each package is staged into its `dist` by the shared stage,
 * then `pnpm pack` runs there so `workspace:*` dependencies become the version the tarball
 * declares. The tarballs land in `.release/`, and the packed package.json is checked for any
 * `workspace:` left over. `packAll()` answers the tarballs; `node scripts/release/pack.js` packs
 * everything and prints them.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stage } from "./stage.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RELEASE = join(ROOT, ".release");

/**
 * Every public package folder of the workspace, in name order.
 * @returns {string[]}
 */
export const publicPackages = () => readdirSync(join(ROOT, "packages"))
  .map((name) => join(ROOT, "packages", name))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .filter((dir) => {
    const manifest = /** @type {{ private?: boolean }} */ (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));
    return manifest.private !== true;
  })
  .sort();

/**
 * The tarball `pnpm pack` writes for a staged manifest.
 * @param {Record<string, unknown>} manifest
 * @returns {string}
 */
export const tarballOf = (manifest) => join(RELEASE, `${String(manifest.name).replace(/^@/, "").replace("/", "-")}-${String(manifest.version)}.tgz`);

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
 * Stage and pack the given package folders, checking each tarball's package.json for `workspace:`.
 * @param {string[]} dirs
 * @returns {string[]} The tarballs, in the given order.
 */
export const packDirs = (dirs) => {
  mkdirSync(RELEASE, { recursive: true });
  const tarballs = [];
  for (const dir of dirs) {
    const { dir: staged, manifest } = stage(dir);
    packStaged(staged);
    const tarball = tarballOf(manifest);
    if (!existsSync(tarball)) throw new Error(`pnpm pack wrote no ${tarball}`);
    const packed = packedManifest(tarball);
    for (const [name, version] of Object.entries(/** @type {Record<string, string>} */ (packed.dependencies ?? {})))
      if (version.includes("workspace:")) throw new Error(`${String(manifest.name)} keeps ${name}: ${version} in its tarball`);
    tarballs.push(tarball);
  }
  return tarballs;
};

/**
 * Stage and pack every public package.
 * @returns {string[]} The tarballs, in package order.
 */
export const packAll = () => packDirs(publicPackages());

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const tarballs = args.length > 0 ? packDirs(args.map((arg) => resolve(process.cwd(), arg))) : packAll();
  for (const tarball of tarballs) console.log(tarball);
}
