/**
 * @file Rehearse a release from tarballs. Pack every public package, generate a fresh
 * `light new web --npm --no-install` app, point each `@lightstart/*` dependency (and a pnpm
 * override so transitive ones follow) at the tarballs, install offline, then serve the app and
 * fetch its page, build it, check it, typecheck it and run its tests. It stops at the first
 * failure and names it. `node scripts/release/rehearse.js` runs the rehearsal.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packAll, packedManifest } from "./pack.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * A free TCP port on the loopback address.
 * @returns {Promise<number>}
 */
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    server.close(() => resolve(port));
  });
});

/**
 * Wait until the app answers the path, or reject with the server's output.
 * @param {string} url
 * @param {() => string} output
 * @param {number} [tries]
 * @returns {Promise<number>}
 */
const waitFor = async (url, output, tries = 120) => {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.status;
    } catch {
      const text = output();
      if (/EADDRINUSE|Error:|failed/i.test(text) && attempt > 2) throw new Error(text);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No answer from ${url}\n${output()}`);
};

/**
 * Serve the generated app, fetch its page (and its admin, when it has one), then stop it.
 * @param {string} app
 * @returns {Promise<void>}
 */
const serveOnce = async (app) => {
  const port = await freePort();
  let output = "";
  const child = spawn("pnpm", ["exec", "light", "serve", "--port", String(port)], { cwd: app, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  try {
    const status = await waitFor(`http://127.0.0.1:${port}/`, () => output);
    if (status !== 200) throw new Error(`GET / answered ${status}`);
    const hasAdmin = existsSync(join(app, "src", "admin.ts")) || existsSync(join(app, "src", "admin.js"));
    if (hasAdmin) {
      const admin = await waitFor(`http://127.0.0.1:${port}/admin`, () => output);
      if (admin !== 200) throw new Error(`GET /admin answered ${admin}`);
    }
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
  }
};

/**
 * Run one app command, naming it when it fails.
 * @param {string} app
 * @param {string[]} args
 * @returns {void}
 */
const runInApp = (app, args) => {
  try {
    execFileSync("pnpm", ["exec", ...args], { cwd: app, stdio: "inherit" });
  } catch {
    throw new Error(`light ${args.join(" ")} failed`);
  }
};

/**
 * Pack, generate, install from tarballs and run the app's gates.
 * @returns {Promise<void>}
 */
export const rehearse = async () => {
  const tarballs = packAll();
  const byName = new Map(tarballs.map((tarball) => [String(packedManifest(tarball).name), tarball]));
  const app = join(mkdtempSync(join(tmpdir(), "light-rehearse-")), "app");
  process.stdout.write(`\nRehearsing ${String(byName.size)} tarballs in ${app}\n`);
  try {
    execFileSync("node", [join(ROOT, "packages", "cli", "bin", "light.js"), "new", "web", app, "--npm", "--no-install"], { cwd: ROOT, stdio: "inherit" });
    const manifestPath = join(app, "package.json");
    const manifest = /** @type {{ dependencies?: Record<string, string>, devDependencies?: Record<string, string>, pnpm?: Record<string, unknown> }} */ (JSON.parse(readFileSync(manifestPath, "utf8")));
    const overrides = /** @type {Record<string, string>} */ ({});
    for (const [name, tarball] of byName) overrides[name] = `file:${tarball}`;
    for (const field of ["dependencies", "devDependencies"]) {
      const deps = manifest[field];
      if (deps === undefined) continue;
      for (const name of Object.keys(deps)) {
        const tarball = byName.get(name);
        if (tarball !== undefined) deps[name] = `file:${tarball}`;
      }
    }
    manifest.pnpm = { ...(manifest.pnpm ?? {}), overrides };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    process.stdout.write("\nInstalling offline\n");
    execFileSync("pnpm", ["install", "--offline", "--ignore-workspace"], { cwd: app, stdio: "inherit" });
    process.stdout.write("\nServing\n");
    await serveOnce(app);
    process.stdout.write("\nBuilding\n");
    runInApp(app, ["light", "build"]);
    process.stdout.write("\nChecking\n");
    runInApp(app, ["light", "check"]);
    process.stdout.write("\nTypechecking\n");
    runInApp(app, ["light", "typecheck"]);
    process.stdout.write("\nTesting\n");
    const tests = readdirSync(join(app, "test"), { recursive: true })
      .map((file) => `test/${String(file)}`)
      .filter((file) => /\.test\./.test(file));
    if (tests.length > 0) runInApp(app, ["light", "test", ...tests]);
    process.stdout.write("\nRehearsal passed\n");
    rmSync(dirname(app), { recursive: true, force: true });
  } catch (error) {
    process.stderr.write(`\nRehearsal failed in ${app}\n`);
    throw error;
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  rehearse().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
