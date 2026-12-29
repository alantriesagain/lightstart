/**
 * @file Building an importmap from package manifests, merging it with a page's, and reading the
 * map an HTML page already carries.
 */
import { join } from "node:path";
import { importMapFor, importmapFromHtml, isLightPackage, mergeImportMaps, packageImports } from "../importmap.ts";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";

const root = "/w/project";
const app = { name: "app", exports: { ".": "./index.js", "./types": "./src/types.ts", "./*": "./src/*" } };
const dep = { name: "@scope/dep", exports: { ".": { import: "./main.js" }, "./sub": { default: "./sub.js" } } };
const map = importMapFor(root, [
  { dir: root, pkg: app },
  { dir: join(root, "node_modules", "@scope", "dep"), pkg: dep },
]);

eq("the root package's main", map["app"] ?? "", "/index.js");
eq("a root subpath", map["app/types"] ?? "", "/src/types.ts");
eq("a root wildcard", map["app/"] ?? "", "/");
eq("a dependency by its conditional export", map["@scope/dep"] ?? "", "/node_modules/@scope/dep/main.js");
eq("a dependency subpath", map["@scope/dep/sub"] ?? "", "/node_modules/@scope/dep/sub.js");
ok("only the keys the exports name", Object.keys(map).sort().join(",") === ["app", "app/", "app/types", "@scope/dep", "@scope/dep/sub"].sort().join(","));
eqn("a manifest with no name contributes nothing", packageImports(root, root, {}).length, 0);

const three = {
  name: "three",
  exports: {
    ".": { import: "./build/three.module.js", require: "./build/three.cjs" },
    "./examples/jsm/*": "./examples/jsm/*",
    "./addons": "./examples/jsm/Addons.js",
    "./addons/*": "./examples/jsm/*",
    "./features/*": "./src/*.js",
  },
};
const patterns = importMapFor(root, [
  { dir: join(root, "node_modules", "three"), pkg: three },
  { dir: join(root, "node_modules", "lib"), pkg: { name: "lib", exports: { "./*": "./src/*" } } },
  { dir: join(root, "node_modules", "flat"), pkg: { name: "flat", exports: { "./*": "./*" } } },
]);
eq("an import beside a require", patterns["three"] ?? "", "/node_modules/three/build/three.module.js");
eq("a pattern is a trailing-slash entry", patterns["three/addons/"] ?? "", "/node_modules/three/examples/jsm/");
eq("a plain subpath beside its pattern", patterns["three/addons"] ?? "", "/node_modules/three/examples/jsm/Addons.js");
ok("a pattern with more after its star is left out", patterns["three/features/"] === undefined);
eq("a whole-package pattern keeps its folder", patterns["lib/"] ?? "", "/node_modules/lib/src/");
eq("a whole-package pattern over the package's root", patterns["flat/"] ?? "", "/node_modules/flat/");

const conditions = importMapFor(root, [
  { dir: join(root, "a"), pkg: { name: "ordered", exports: { ".": { types: "./x.d.ts", import: "./x.mjs", default: "./x.cjs" } } } },
  { dir: join(root, "b"), pkg: { name: "nested", exports: { ".": { node: "./node.js", browser: { import: "./page.mjs", require: "./page.cjs" }, default: "./any.js" } } } },
  { dir: join(root, "c"), pkg: { name: "bare", exports: { import: "./bare.mjs", require: "./bare.cjs" } } },
  { dir: join(root, "d"), pkg: { name: "old", exports: { ".": { require: "./old.cjs" } } } },
  { dir: join(root, "e"), pkg: { name: "listed", exports: { ".": [{ worker: "./w.js" }, "./listed.js"] } } },
]);
eq("conditions are read in the order they are written", conditions["ordered"] ?? "", "/a/x.mjs");
eq("nested conditions, a page's before node's", conditions["nested"] ?? "", "/b/page.mjs");
eq("exports that are only conditions", conditions["bare"] ?? "", "/c/bare.mjs");
eq("a package with nothing for a page keeps what it has", conditions["old"] ?? "", "/d/old.cjs");
eq("the first target of a list that matches", conditions["listed"] ?? "", "/e/listed.js");

const warnings: string[] = [];
const firstWins = importMapFor(root, [
  { dir: join(root, "a"), pkg: { name: "lib", exports: { ".": "./v1.js" } }, from: "first" },
  { dir: join(root, "b"), pkg: { name: "lib", exports: { ".": "./v2.js" } }, from: "second" },
], { warn: (message: string) => warnings.push(message) });
eq("a specifier two packages name keeps the first target", firstWins["lib"] ?? "", "/a/v1.js");
ok("and the conflict names both packages", warnings.some((warning) => warning.includes("first") && warning.includes("second")));

ok("a package declaring light.extension is followed", isLightPackage({ light: { extension: "./x.js" } }));
ok("a package declaring light.admin is followed", isLightPackage({ light: { admin: "./x.js" } }));
ok("a package declaring light.tags is followed", isLightPackage({ light: { tags: "tags.json" } }));
ok("a package declaring light.locales is followed", isLightPackage({ light: { locales: true } }));
ok("a plain package is not", !isLightPackage({ name: "plain" }));
ok("a package with light.locales false is not", !isLightPackage({ light: { locales: false } }));

const merged = mergeImportMaps({ a: "/a.js", b: "/b.js" }, { b: "/page-b.js", c: "/c.js" });
eq("the page's entry wins", merged["b"] ?? "", "/page-b.js");
eq("both maps keep the rest", (merged["a"] ?? "") + " " + (merged["c"] ?? ""), "/a.js /c.js");

const html = '<html><head><script type="importmap">{"imports":{"x":"/x.js","n":1}}</script></head></html>';
const page = importmapFromHtml(html);
eq("the page's importmap is read", page["x"] ?? "", "/x.js");
ok("a non-string target is dropped", page["n"] === undefined);
eqn("a page with no importmap has none", Object.keys(importmapFromHtml("<html></html>")).length, 0);
eqn("malformed JSON is no map", Object.keys(importmapFromHtml('<script type="importmap">{</script>')).length, 0);
done();
