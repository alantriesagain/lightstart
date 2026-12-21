/**
 * @file Rehearse a release from tarballs. Pack every public package, generate a fresh
 * `light new web --npm --no-install` app, point each `@lightstart/*` dependency at the tarballs,
 * install, then serve the app and fetch its page, build it, check it, typecheck it and run its
 * tests. By default the dependencies are `file:` tarballs with a pnpm override so transitive ones
 * follow, and install is offline; with `--urls`, the tarballs are served from a local HTTP server,
 * packed with that server as their base URL, and installed from those URLs with no overrides. It
 * stops at the first failure and names it. `node scripts/release/rehearse.js [--urls]` runs the
 * rehearsal.
 */
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packAll, packedManifest } from "./pack.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RELEASE = join(ROOT, ".release");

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
 * Serve the release tarballs from `.release/` over HTTP on the loopback address.
 * @param {string} dir
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
const serveRelease = async (dir) => {
  const server = createHttpServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    const name = pathname.replace(/^\/+/, "");
    const file = join(dir, name);
    if (name === "" || name.includes("/") || name.includes("..") || !name.endsWith(".tgz") || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404);
      response.end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "application/gzip", "content-length": statSync(file).size });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).pipe(response);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
};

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
 * Run a command without blocking this process's event loop, so the release server keeps answering.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string }} options
 * @returns {Promise<void>}
 */
const runAsync = (command, args, options) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { ...options, stdio: "inherit" });
  child.once("error", reject);
  child.once("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`${command} ${args.join(" ")} failed with exit code ${String(code)}`));
  });
});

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
 * @param {{ urls?: boolean }} [options]
 * @returns {Promise<void>}
 */
export const rehearse = async (options = {}) => {
  const urls = options.urls === true;
  const server = urls ? await serveRelease(RELEASE) : undefined;
  const app = join(mkdtempSync(join(tmpdir(), "light-rehearse-")), "app");
  try {
    const tarballs = server === undefined ? packAll() : packAll({ baseUrl: server.url });
    const byName = new Map(tarballs.map((tarball) => [String(packedManifest(tarball).name), tarball]));
    process.stdout.write(`\nRehearsing ${String(byName.size)} tarballs in ${app}${urls ? ` from ${server?.url}` : ""}\n`);
    execFileSync("node", [join(ROOT, "packages", "cli", "bin", "light.js"), "new", "web", app, "--npm", "--no-install"], { cwd: ROOT, stdio: "inherit" });
    const manifestPath = join(app, "package.json");
    const manifest = /** @type {{ dependencies?: Record<string, string>, devDependencies?: Record<string, string>, pnpm?: Record<string, unknown> }} */ (JSON.parse(readFileSync(manifestPath, "utf8")));
    const overrides = /** @type {Record<string, string>} */ ({});
    for (const [name, tarball] of byName)
      overrides[name] = urls && server !== undefined ? `${server.url}/${basename(tarball)}` : `file:${tarball}`;
    for (const field of ["dependencies", "devDependencies"]) {
      const deps = manifest[field];
      if (deps === undefined) continue;
      for (const name of Object.keys(deps)) {
        const target = overrides[name];
        if (target !== undefined) deps[name] = target;
      }
    }
    if (urls) {
      if (manifest.pnpm !== undefined) delete manifest.pnpm.overrides;
    } else manifest.pnpm = { ...(manifest.pnpm ?? {}), overrides };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    writeFileSync(join(app, "pnpm-workspace.yaml"), `${urls ? "blockExoticSubdeps: false\n" : ""}allowBuilds:\n  esbuild: true\n`);
    process.stdout.write(urls ? "\nInstalling from URLs\n" : "\nInstalling offline\n");
    await runAsync("pnpm", urls ? ["install"] : ["install", "--offline"], { cwd: app });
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
    // The fresh app may resolve a newer playwright than any browser already downloaded.
    if (tests.some((file) => /\.browser\.test\./.test(file))) runInApp(app, ["playwright", "install", "chromium-headless-shell"]);
    if (tests.length > 0) runInApp(app, ["light", "test", ...tests]);
    process.stdout.write("\nRehearsal passed\n");
    rmSync(dirname(app), { recursive: true, force: true });
  } catch (error) {
    process.stderr.write(`\nRehearsal failed in ${app}\n`);
    throw error;
  } finally {
    if (server !== undefined) await server.close();
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  rehearse({ urls: process.argv.includes("--urls") }).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
