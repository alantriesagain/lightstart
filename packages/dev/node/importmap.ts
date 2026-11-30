/**
 * @file Reading the project's `package.json` and building its importmap from the packages it
 * declares under `node_modules`; node-only because it reads the disk.
 */
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { declaredPackages, importMapFor, isLightPackage, type ImportMap, type ImportMapLog, type PackageManifest } from "../importmap.ts";
import { tunnelOf, type DevTunnel } from "./tunnel.ts";

/** The project's `package.json`, or null when it has none or it is not JSON. */
export const readPackageJson = (dir: string): PackageManifest | null => {
  const file = join(dir, "package.json");
  if (!existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as PackageManifest) : null;
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** `light.dev.port` from a manifest, when it is a number. */
export const devPortOf = (pkg: PackageManifest | null): number | null => {
  if (pkg === null) return null;
  const light = (pkg as Record<string, unknown>)["light"];
  if (!isRecord(light)) return null;
  const dev = light["dev"];
  if (!isRecord(dev)) return null;
  return typeof dev["port"] === "number" ? dev["port"] : null;
};

/** `light.dev.check` from a manifest: false only when the project turns the check off after a change. */
export const devCheckOf = (pkg: PackageManifest | null): boolean => {
  if (pkg === null) return true;
  const light = (pkg as Record<string, unknown>)["light"];
  if (!isRecord(light)) return true;
  const dev = light["dev"];
  if (!isRecord(dev)) return true;
  return dev["check"] !== false;
};

/** `light.dev.tunnel` from a manifest: a hostname, or `{ hostname, paths }`. */
export const devTunnelOf = (pkg: PackageManifest | null): DevTunnel | null => {
  if (pkg === null) return null;
  const light = (pkg as Record<string, unknown>)["light"];
  if (!isRecord(light)) return null;
  const dev = light["dev"];
  if (!isRecord(dev)) return null;
  return tunnelOf(dev["tunnel"]);
};

/**
 * The folder a package is served from: its real path when that lies inside the project, so a
 * workspace package linked into `node_modules` has one URL, the one a page's own importmap names.
 */
const servedDir = (projectDir: string, dir: string, name?: string): string => {
  const real = realpathSync(dir);
  const rel = relative(realpathSync(projectDir), real);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`)) {
    if (name !== undefined) {
      const linked = join(projectDir, "node_modules", name);
      try {
        if (existsSync(join(linked, "package.json")) && realpathSync(linked) === real) return linked;
      } catch {}
    }
    return dir;
  }
  return join(projectDir, rel);
};

const runtimePackages = (pkg: PackageManifest): string[] => {
  const out: string[] = [];
  for (const section of [pkg.dependencies, pkg.peerDependencies]) {
    if (!isRecord(section)) continue;
    for (const name of Object.keys(section)) if (!out.includes(name)) out.push(name);
  }
  return out;
};

/** The folder of `name` as node would resolve it from `dir`, walking up its `node_modules` folders. */
const resolvedPackageDir = (dir: string, name: string): string | null => {
  let current = dir;
  while (true) {
    const candidate = join(current, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
};

/**
 * The project's own entries and those of every package it declares and has in `node_modules`,
 * plus the dependencies of every one of those packages that declares a `light` field, resolved
 * from that package's folder and followed through light packages. A plain package's own
 * dependencies are its bundle's concern and are not followed.
 */
export const buildImportMap = (projectDir: string, log?: ImportMapLog): ImportMap => {
  const root = readPackageJson(projectDir);
  const packages: Array<{ dir: string; pkg: PackageManifest; from?: string }> = [];
  const followed: Array<{ realDir: string; served: string; pkg: PackageManifest }> = [];
  const seen = new Set<string>();
  const add = (dir: string, pkg: PackageManifest, name: string, from: string): void => {
    const real = realpathSync(dir);
    if (seen.has(real)) return;
    seen.add(real);
    const served = servedDir(projectDir, dir, name);
    packages.push({ dir: served, pkg, from });
    if (isLightPackage(pkg)) followed.push({ realDir: real, served, pkg });
  };
  const projectName = typeof root?.name === "string" && root.name !== "" ? root.name : "the project";
  if (root !== null) packages.push({ dir: projectDir, pkg: root, from: projectName });
  for (const name of declaredPackages(root)) {
    const dir = join(projectDir, "node_modules", name);
    const pkg = readPackageJson(dir);
    if (pkg !== null) add(dir, pkg, name, projectName);
  }
  while (followed.length > 0) {
    const parent = followed.shift();
    if (parent === undefined) break;
    for (const name of runtimePackages(parent.pkg)) {
      const resolved = resolvedPackageDir(parent.realDir, name);
      if (resolved === null) continue;
      // A package in the parent's own node_modules is served under the parent's URL, so a parent
      // linked in from outside the project (a workspace link) still gives its dependency a path
      // the dev server answers.
      const dir = resolved === join(parent.realDir, "node_modules", name) ? join(parent.served, "node_modules", name) : resolved;
      const pkg = readPackageJson(dir);
      if (pkg !== null) add(dir, pkg, name, typeof parent.pkg.name === "string" && parent.pkg.name !== "" ? parent.pkg.name : "a package");
    }
  }
  return importMapFor(projectDir, packages, log);
};

