// node-only
/**
 * @file The importmap follows the dependencies of the packages that declare a `light` field,
 * resolves each from its own folder, stops at a plain package, keeps the project's version on a
 * conflict, and reports the package that lost.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { buildImportMap } from "../node/importmap.ts";

const write = (path: string, content: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

const manifest = (name: string, extra: Record<string, unknown>): string => JSON.stringify({ name, version: "0.0.0", type: "module", exports: { ".": "./index.js" }, ...extra });

const project = mkdtempSync(join(tmpdir(), "light-importmap-"));
try {
  const node = (path: string): string => join(project, "node_modules", path);

  write(join(project, "package.json"), JSON.stringify({ name: "fixture-project", version: "0.0.0", type: "module", dependencies: { "light-pkg": "0.0.0", "plain-pkg": "0.0.0", "other-light": "0.0.0" } }));

  write(node("light-pkg/package.json"), manifest("light-pkg", { light: { extension: "./extension.js" }, dependencies: { third: "1.0.0", "deep-light": "0.0.0" } }));
  write(node("light-pkg/node_modules/third/package.json"), manifest("third", { version: "1.0.0" }));
  write(node("light-pkg/node_modules/deep-light/package.json"), manifest("deep-light", { light: { tags: "tags.json" }, dependencies: { "deep-third": "0.0.0" } }));
  write(node("light-pkg/node_modules/deep-light/node_modules/deep-third/package.json"), manifest("deep-third", {}));

  write(node("other-light/package.json"), manifest("other-light", { light: { admin: "./admin.js" }, dependencies: { third: "2.0.0" } }));
  write(node("other-light/node_modules/third/package.json"), manifest("third", { version: "2.0.0" }));

  write(node("plain-pkg/package.json"), manifest("plain-pkg", { dependencies: { hidden: "0.0.0" } }));
  write(node("plain-pkg/node_modules/hidden/package.json"), manifest("hidden", {}));

  const warnings: string[] = [];
  const map = buildImportMap(project, { warn: (message: string) => warnings.push(message) });

  eq("a light package's third-party dependency is mapped", map["third"] ?? "", "/node_modules/light-pkg/node_modules/third/index.js");
  eq("a light package's dependency is followed through another light package", map["deep-third"] ?? "", "/node_modules/light-pkg/node_modules/deep-light/node_modules/deep-third/index.js");
  ok("a plain package's dependency is not followed", map["hidden"] === undefined);
  eq("the first version found wins", map["third"] ?? "", "/node_modules/light-pkg/node_modules/third/index.js");
  ok("the conflict names both packages", warnings.some((warning) => warning.includes("light-pkg") && warning.includes("other-light") && warning.includes("third")));

  write(join(project, "package.json"), JSON.stringify({ name: "fixture-project", version: "0.0.0", type: "module", dependencies: { third: "3.0.0", "light-pkg": "0.0.0", "other-light": "0.0.0" } }));
  write(node("third/package.json"), manifest("third", { version: "3.0.0" }));
  const projectWarns: string[] = [];
  const withProject = buildImportMap(project, { warn: (message: string) => projectWarns.push(message) });
  eq("the project's own version wins", withProject["third"] ?? "", "/node_modules/third/index.js");
  ok("and the packages that differ are named", projectWarns.some((warning) => warning.includes("third") && warning.includes("light-pkg")));
} finally {
  rmSync(project, { recursive: true, force: true });
}
done();
