/**
 * @file The package as npm gets it, for every public package. Sources (tests, fixtures, demos,
 * benchmarks, probes and scripts left out) become the JavaScript node runs inside `node_modules`,
 * where it strips no types, with a `.d.ts` beside each module. Relative and `@lightstart/...`
 * specifiers that name a `.ts` file become `.js`, and a type-only module still yields an empty
 * `.js` so a runtime `export *` resolves. Runtime assets (CSS, `tags.json`, `locales/`, templates,
 * `cli/`, `bin`, the desktop shim, README and LICENSE) ship as they are. `stage(packageDir)` writes
 * `dist` and answers its folder and manifest; a package's `npm run pack` runs `scripts/release/pack.js` on itself.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const LEFT_OUT = new Set(["dist", "node_modules", "scripts", "test", "tests", "fixtures", "benchmarks", "probes", "demo", "demos", "examples", "coverage", "out"]);

const SIDE_FILE = /\.(test|spec|demo|bench|benchmark)\.(js|ts)$/;

const ROOT_SKIP = new Set(["package.json", "tsconfig.json", "AGENTS.md", "PLAN.md", "NEXT.md", "coverage-baseline.json"]);

const ASSETS = /\.(css|json|html|tpl|svg|txt|mjs)$/;

const WHOLE_DIRS = ["templates/", "locales/", "native/desktop/shim/"];

const LIGHT_SKIP = /^(native\/(run|coverage|diagnostics)\.js|native\/assert\.ts|native\/tui\/(bench|microbench|elements-bench|demo|test-(terminal|views|lines))\.(js|ts)|native\/desktop\/((smoke|coverage|frameless-check)\.js|(demo|out)\/.*))$/;

const LIGHT_KEEP_TS = /^native\/desktop\/ffi\.ts$/;

const LIB_SKIP = /^native\/ffi\.json$/;

const TS_SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bdeclare\s+module\s*)(["'])([^"']+)\.ts\2/g;

/**
 * A module's `.ts` specifiers as the `.js` files the package ships.
 * @param {string} source
 * @returns {string}
 */
export const toJsSpecifiers = (source) => source.replace(TS_SPECIFIER, "$1$2$3.js$2");

/**
 * A TypeScript module as JavaScript, or null when it holds only types.
 * @param {string} file
 * @returns {string | null}
 */
const strippedModule = (file) => {
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  try {
    const js = stripTypeScriptTypes(readFileSync(file, "utf8"));
    const code = js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/export\s*\{\s*\};?/g, "").replace(/^\s*import\s[^;]*?\sfrom\s*["'][^"']+["'];?/gm, "");
    return code.trim() === "" ? null : toJsSpecifiers(js);
  } finally {
    process.emitWarning = warn;
  }
};

/**
 * Whether a staged path is a whole directory whose files all ship.
 * @param {string} path
 * @returns {boolean}
 */
const inWholeDir = (path) => WHOLE_DIRS.some((dir) => path.startsWith(dir));

/**
 * Every staged file of a package, relative to it.
 * @param {string} dir
 * @param {string} [base]
 * @param {boolean} [keepTest] Whether a `test/` folder holds runtime helpers (light and app do).
 * @returns {string[]}
 */
const walk = (dir, base = dir, keepTest = false) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    const rel = relative(base, path);
    if (entry.isDirectory()) {
      if ((LEFT_OUT.has(entry.name) && !(keepTest && entry.name === "test")) || entry.name.startsWith(".")) return [];
      return walk(path, base, keepTest);
    }
    const whole = inWholeDir(rel);
    if (!whole && (entry.name.startsWith(".") || SIDE_FILE.test(entry.name) || ROOT_SKIP.has(entry.name))) return [];
    if (entry.name.endsWith(".d.ts")) return [];
    const docs = entry.name === "LICENSE" || entry.name.startsWith("README");
    const isSource = /\.(ts|js)$/.test(entry.name);
    if (whole || docs || (isSource && !entry.name.endsWith(".md")) || ASSETS.test(entry.name)) return [rel];
    return [];
  });

/**
 * Every file under a directory, relative to it, declarations and the rest included.
 * @param {string} dir
 * @param {string} [base]
 * @returns {string[]}
 */
const everyFile = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? everyFile(path, base) : [relative(base, path)];
  });

/**
 * The exports of a package, naming the staged `.js` and `.d.ts` files.
 * @param {Record<string, unknown>} exports
 * @returns {Record<string, unknown>}
 */
const stagedExports = (exports) => {
  /** @type {Record<string, unknown>} */
  const shipped = {};
  for (const [key, target] of Object.entries(exports)) {
    if (typeof target === "string") {
      if (target === "./*" || !target.endsWith(".ts")) shipped[key] = target;
      else shipped[key] = { types: target.replace(/\.ts$/, ".d.ts"), default: target.replace(/\.ts$/, ".js") };
      continue;
    }
    if (target !== null && typeof target === "object") {
      const conditions = /** @type {Record<string, unknown>} */ ({ ...target });
      if (typeof conditions.types === "string") conditions.types = conditions.types.replace(/\.ts$/, ".d.ts");
      if (typeof conditions.default === "string") conditions.default = conditions.default.replace(/\.ts$/, ".js");
      shipped[key] = conditions;
      continue;
    }
    shipped[key] = target;
  }
  return shipped;
};

/**
 * Stage a package into its `dist`: the JavaScript node runs, a `.d.ts` beside each module, its
 * runtime assets, and a package.json whose exports and files name them.
 * @param {string} packageDir The package root.
 * @returns {{ dir: string, manifest: Record<string, unknown> }}
 */
export const stage = (packageDir) => {
  const pkg = join(packageDir);
  const dist = join(pkg, "dist");
  rmSync(dist, { recursive: true, force: true });
  const source = /** @type {{ name?: string, exports?: Record<string, unknown>, scripts?: unknown, devDependencies?: unknown, [key: string]: unknown }} */ (JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")));
  const light = source.name === "@lightstart/light";
  const lib = source.name === "@lightstart/lib";
  const keepTest = light || source.name === "@lightstart/app";
  const files = walk(pkg, pkg, keepTest).filter((file) => (!light || !LIGHT_SKIP.test(file)) && (!lib || !LIB_SKIP.test(file)));
  for (const file of files) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(pkg, file), join(dist, file), { preserveTimestamps: true });
  }
  const jsWithDeclaration = files.filter((file) => file.endsWith(".js") && files.includes(file.replace(/\.js$/, ".d.ts")));
  writeFileSync(join(dist, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      allowJs: true,
      declaration: true,
      emitDeclarationOnly: true,
      allowImportingTsExtensions: true,
      target: "es2024",
      module: "esnext",
      moduleResolution: "bundler",
      lib: ["es2024", "dom", "dom.iterable"],
      types: ["node"],
      strict: true,
      skipLibCheck: true,
    },
    include: ["**/*.js", "**/*.ts"],
    exclude: jsWithDeclaration,
  }));
  const { scripts: _scripts, devDependencies: _devDependencies, exports: sourceExports, files: _files, ...rest } = source;
  if (light) delete rest.light;
  const manifest = { ...rest, exports: stagedExports(sourceExports ?? { "./*": "./*" }), files: ["**/*"] };
  writeFileSync(join(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", dist], { stdio: "inherit" });
  for (const file of everyFile(dist))
    if (file.endsWith(".d.ts")) writeFileSync(join(dist, file), toJsSpecifiers(readFileSync(join(dist, file), "utf8")));
    else if (file.endsWith(".ts")) {
      const kept = light && LIGHT_KEEP_TS.test(file);
      const js = strippedModule(join(dist, file));
      writeFileSync(join(dist, file.replace(/\.ts$/, ".js")), js ?? "");
      if (!kept) rmSync(join(dist, file));
    } else if (file.endsWith(".js")) writeFileSync(join(dist, file), toJsSpecifiers(readFileSync(join(dist, file), "utf8")));
    else if (file === "tsconfig.json") rmSync(join(dist, file));
  manifest.files = everyFile(dist).filter((file) => file !== "package.json");
  writeFileSync(join(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { dir: dist, manifest };
};

/**
 * The directory a package stages into.
 * @param {string} packageDir
 * @returns {string}
 */
export const distOf = (packageDir) => join(packageDir, "dist");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { dir } = stage(join(ROOT, "packages", "light"));
  execFileSync("pnpm", ["pack"], { cwd: dir, stdio: "inherit" });
}
