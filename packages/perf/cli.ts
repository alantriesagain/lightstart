/**
 * @file The command line for a measurement: `measure` saves a page's numbers
 * to JSON, `compare` prints two saved measurements as a table. Run it with
 * `node packages/perf/cli.ts <command> ...`.
 */

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compare, formatTable } from "./compare.ts";
import { measure } from "./measure.ts";
import type { Measurement, StepOptions } from "./types.ts";

interface Parsed {
  positional: string[];
  flags: Map<string, string | boolean>;
}

const parse = (argv: readonly string[]): Parsed => {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (!argument.startsWith("--")) {
      positional.push(argument);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(argument.slice(2), next);
      index++;
    } else {
      flags.set(argument.slice(2), true);
    }
  }
  return { positional, flags };
};

const text = (parsed: Parsed, name: string): string | undefined => {
  const value = parsed.flags.get(name);
  return typeof value === "string" ? value : undefined;
};

const number = (parsed: Parsed, name: string, fallback: number): number => {
  const value = text(parsed, name);
  if (value === undefined) return fallback;
  const parsedValue = Number(value);
  return Number.isFinite(parsedValue) ? parsedValue : fallback;
};

const loadSteps = async (file: string): Promise<StepOptions[]> => {
  const module = (await import(pathToFileURL(resolve(file)).href)) as { default?: unknown };
  if (!Array.isArray(module.default)) throw new Error(`${file} must default-export an array of steps`);
  return module.default.map((entry: unknown, index: number) => {
    if (typeof entry !== "object" || entry === null) throw new Error(`Step ${index} in ${file} is not an object`);
    const record = entry as Record<string, unknown>;
    if (typeof record.name !== "string" || typeof record.script !== "string") throw new Error(`Step ${index} in ${file} needs a name and a script`);
    const step: StepOptions = { name: record.name, script: record.script };
    if (typeof record.wait === "number") step.wait = record.wait;
    return step;
  });
};

const measureCommand = async (parsed: Parsed): Promise<void> => {
  const url = parsed.positional[0];
  if (url === undefined) throw new Error("measure needs a url");
  const stepsFile = text(parsed, "steps");
  const steps = stepsFile === undefined ? [] : await loadSteps(stepsFile);
  const result = await measure({
    url,
    steps,
    chromium: text(parsed, "chromium") ?? "chromium",
    viewport: {
      width: number(parsed, "width", 1280),
      height: number(parsed, "height", 720),
      deviceScaleFactor: number(parsed, "scale", 1),
      mobile: parsed.flags.has("mobile"),
    },
    runs: number(parsed, "runs", 3),
    settle: number(parsed, "settle", 500),
    timeout: number(parsed, "timeout", 30000),
  });
  const json = `${JSON.stringify(result, null, 2)}\n`;
  const out = text(parsed, "out");
  if (out === undefined) process.stdout.write(json);
  else await writeFile(out, json);
};

const compareCommand = async (parsed: Parsed): Promise<void> => {
  const [beforeFile, afterFile] = parsed.positional;
  if (beforeFile === undefined || afterFile === undefined) throw new Error("compare needs two measurement files");
  const before = JSON.parse(await readFile(beforeFile, "utf8")) as Measurement;
  const after = JSON.parse(await readFile(afterFile, "utf8")) as Measurement;
  const threshold = number(parsed, "threshold", 0.1);
  process.stdout.write(`${formatTable(compare(before, after), { threshold })}\n`);
};

const usage = `Usage:
  node packages/perf/cli.ts measure <url> [--steps steps.js] [--out a.json]
    [--width 1280] [--height 720] [--scale 1] [--mobile] [--runs 3]
    [--settle 500] [--timeout 30000] [--chromium chromium]
  node packages/perf/cli.ts compare <before.json> <after.json> [--threshold 0.1]`;

const main = async (argv: readonly string[]): Promise<void> => {
  const [command, ...rest] = argv;
  if (command === "measure") return measureCommand(parse(rest));
  if (command === "compare") return compareCommand(parse(rest));
  throw new Error(usage);
};

const invoked = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invoked) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
