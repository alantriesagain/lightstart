/**
 * @file `light prove`: proves the functions a project marks with `@proven` or
 * `@requires`, and the theorems of its proof files.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { walkFiles } from "@lightstart/cli/node";
import { LEAN_VERSION, findLean } from "../../lean/run.ts";
import { mentionsProofs, proofFileOf, proveFile } from "../../prove.ts";
import type { Result } from "../../prove.ts";
import { findScriptc } from "../../try/binary.ts";
import { openRecords } from "../../record.ts";
import { reportLines, summaryLine } from "../../report.ts";

const SOURCE = /\.[cm]?[jt]s$/;
/** Folders a search leaves out: what is not the project's own source, and tests. */
const SKIPPED = new Set(["node_modules", "dist", "build", "out", "test", "tests", "fixtures"]);

/** Lean needs about a gigabyte for each file it checks. */
const AT_ONCE = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

const sourcesIn = (path: string, survey: boolean): string[] => {
  const files = statSync(path).isDirectory() ? walkFiles(path, { extensions: [".ts", ".js", ".mts", ".mjs"], prune: (name) => SKIPPED.has(name) || name.startsWith(".") }) : [path.replace(/\.proof\.[jt]s$/, (end) => (existsSync(path.replace(/\.proof\.[jt]s$/, ".ts")) ? ".ts" : end.replace(".proof", "")))];
  return files.filter((file) => SOURCE.test(file) && !/\.(?:proof|test|d)\.[cm]?[jt]s$/.test(file) && (survey || proofFileOf(file) !== null || mentionsProofs(readFileSync(file, "utf8"))));
};

export default defineCommand({
  description: "Prove the functions marked @proven or @requires and the theorems of their .proof.ts files, with Lean checking each proof; --test only tries inputs",
  usage: "light prove [paths...] [--test] [--survey] [--binary] [--fresh]",
  args: {
    paths: { positional: true, rest: true, description: "Files or folders (default: the project)" },
    test: { flag: true, description: "Try many inputs without Lean; nothing is proven" },
    binary: { flag: true, description: "Also compile the functions with scriptc and compare what the native binary answers with what Node answers" },
    fresh: { flag: true, description: "Prove everything again, without the results recorded in proofs.json" },
    survey: { flag: true, description: "Try many inputs on every function as it stands, marked or not and without Lean, and list the ones an input breaks" },
  },
  async run(ctx, args) {
    const { paths } = args;
    const base = ctx.projectDir ?? process.cwd();
    const sources = [...new Set((paths.length === 0 ? [base] : paths.map((path) => resolve(path))).flatMap((path) => sourcesIn(path, args.survey)))].sort();
    if (sources.length === 0) {
      ctx.log.log("No function is marked @proven or @requires, and there is no proof file.");
      return 0;
    }
    const quick = args.test || args.survey;
    const lean = quick ? null : await findLean();
    const scriptc = args.binary ? findScriptc(sources[0] ?? base) : null;
    if (args.binary && scriptc === null) {
      ctx.log.log("The project has no scriptc, so there is no binary to compare. Add it with: pnpm add -D scriptc");
      return 1;
    }
    const records = quick ? null : openRecords(args.fresh);
    const all: Result[] = [];
    for (let i = 0; i < sources.length; i += AT_ONCE) {
      const group = sources.slice(i, i + AT_ONCE);
      const found = await Promise.all(group.map((source) => proveFile(source, lean, { survey: args.survey, scriptc, records })));
      for (const [j, results] of found.entries()) {
        const told = args.survey ? results.filter((result) => result.outcome === "broken") : results;
        all.push(...results);
        if (told.length > 0) ctx.log.log(reportLines(group[j] ?? "", told, base).join("\n"));
      }
    }
    records?.save();
    ctx.log.log(`\n${summaryLine(all)}`);
    if (!quick && lean === null && all.some((result) => result.outcome === "tested")) {
      ctx.log.log(`Lean ${LEAN_VERSION} is not installed, so what proofs.json does not already hold was not proven. Install it from https://lean-lang.org/install, or use --test to only try inputs.`);
      return 1;
    }
    if (args.survey) return all.some((result) => result.outcome === "broken") ? 1 : 0;
    return all.every((result) => result.outcome === "proven" || (args.test && result.outcome === "tested")) ? 0 : 1;
  },
});
