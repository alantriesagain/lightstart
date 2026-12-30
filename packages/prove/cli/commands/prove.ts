/**
 * @file `light prove`: proves the functions a project marks with `@proven` or
 * `@requires`, and the theorems of its proof files.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { walkFiles } from "@lightstart/cli/node";
import { LEAN_VERSION, findLean } from "../../lean/run.ts";
import { mentionsProofs, proofFileOf, proveFile } from "../../prove.ts";
import type { Result } from "../../prove.ts";
import { reportLines, summaryLine } from "../../report.ts";

const SOURCE = /\.[cm]?[jt]s$/;
const SKIPPED = new Set(["node_modules", "dist", "build", "out"]);

const sourcesIn = (path: string): string[] => {
  const files = statSync(path).isDirectory() ? walkFiles(path, { extensions: [".ts", ".js", ".mts", ".mjs"], prune: (name) => SKIPPED.has(name) || name.startsWith(".") }) : [path.replace(/\.proof\.[jt]s$/, (end) => (existsSync(path.replace(/\.proof\.[jt]s$/, ".ts")) ? ".ts" : end.replace(".proof", "")))];
  return files.filter((file) => SOURCE.test(file) && !/\.(?:proof|test|d)\.[cm]?[jt]s$/.test(file) && (proofFileOf(file) !== null || mentionsProofs(readFileSync(file, "utf8"))));
};

export default defineCommand({
  description: "Prove the functions marked @proven or @requires and the theorems of their .proof.ts files, with Lean checking each proof; --test only tries inputs",
  usage: "light prove [paths...] [--test]",
  args: {
    paths: { positional: true, rest: true, description: "Files or folders (default: the project)" },
    test: { flag: true, description: "Try many inputs without Lean; nothing is proven" },
  },
  async run(ctx, args) {
    const { paths } = args;
    const base = ctx.projectDir ?? process.cwd();
    const sources = [...new Set((paths.length === 0 ? [base] : paths.map((path) => resolve(path))).flatMap(sourcesIn))].sort();
    if (sources.length === 0) {
      ctx.log.log("No function is marked @proven or @requires, and there is no proof file.");
      return 0;
    }
    const lean = args.test ? null : await findLean();
    const all: Result[] = [];
    for (const source of sources) {
      const results = await proveFile(source, lean);
      all.push(...results);
      ctx.log.log(reportLines(source, results, base).join("\n"));
    }
    ctx.log.log(`\n${summaryLine(all)}`);
    if (!args.test && lean === null) {
      ctx.log.log(`Lean ${LEAN_VERSION} is not installed, so nothing was proven. Install it from https://lean-lang.org/install, or use --test to only try inputs.`);
      return 1;
    }
    return all.every((result) => result.outcome === "proven" || (args.test && result.outcome === "tested")) ? 0 : 1;
  },
});
