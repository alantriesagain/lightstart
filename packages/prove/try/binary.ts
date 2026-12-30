/**
 * @file The same functions as a native binary: compiles them with scriptc,
 * gives them the inputs of the quick test, and compares each answer with what
 * Node gives. A proof is about the source; this looks at what is shipped.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ANY } from "../form.ts";
import type { Fn, Type } from "../form.ts";
import { TYPED } from "../read/type.ts";
import { LongRun, UnsafeRun, createEvaluator, isThrown } from "./evaluate.ts";
import { hintsOf, inputsFor, toPlain } from "./inputs.ts";

/** How the binary did, for each function: how many answers were the same, what it answered otherwise, and why it could not be compared. */
export interface Compiled {
  same: Map<Fn, number>;
  differs: Map<Fn, string>;
  skipped: Map<Fn, string>;
}

/** Few, as scriptc takes long over a program with thousands of values written out. */
const INPUTS = 150;
const LETTERS = 6000;
const TRIES = 2000;

const run = (command: string, args: string[], cwd: string): Promise<{ code: number | null; out: string; errors: string }> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd, timeout: 180000, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let errors = "";
    child.stdout.on("data", (part: Buffer) => (out += part.toString()));
    child.stderr.on("data", (part: Buffer) => (errors += part.toString()));
    child.on("error", (error) => resolve({ code: null, out, errors: errors + error.message }));
    child.on("close", (code) => resolve({ code, out, errors }));
  });

/** The scriptc of the project `source` is in, or null. */
export const findScriptc = (source: string): string | null => {
  for (let folder = dirname(source); ; folder = dirname(folder)) {
    const command = join(folder, "node_modules", ".bin", "scriptc");
    if (existsSync(command)) return command;
    if (dirname(folder) === folder) return null;
  }
};

/** The array that holds exactly the numbers of `item`. */
const typedName = (item: Type): string => {
  const range = item.kind === "int" ? item.range : undefined;
  return [...TYPED].find(([, [least, most]]) => range?.[0] === least && range[1] === most)?.[0] ?? "Int32Array";
};

/** `value`, which has the type `type`, as TypeScript source. */
const literal = (value: unknown, type: Type): string => {
  if (value === undefined) return "undefined";
  if (type.kind === "maybe" && value !== null) return literal(value, type.of);
  if (Array.isArray(value)) {
    const items = value.map((item, at) => literal(item, type.kind === "list" ? type.item : type.kind === "record" ? (type.fields[at]?.type ?? ANY) : ANY)).join(", ");
    return type.kind === "list" && type.typed === true ? `new ${typedName(type.item)}([${items}])` : `[${items}]`;
  }
  if (typeof value === "object" && value !== null) {
    const typeOf = (key: string): Type => (type.kind === "table" ? type.item : type.kind === "record" ? (type.fields.find((field) => field.name === key)?.type ?? ANY) : ANY);
    return `{ ${Object.entries(value).map(([key, own]) => `${JSON.stringify(key)}: ${literal(own, typeOf(key))}`).join(", ")} }`;
  }
  return typeof value === "number" ? String(value) : JSON.stringify(value);
};

/** The type within `type` whose values have more than the fields the tool reads, such as a class with methods, so that none can be written out. */
const unwritable = (type: Type): string | null => {
  if (type.kind === "list" || type.kind === "table") return unwritable(type.item);
  if (type.kind === "maybe") return unwritable(type.of);
  if (type.kind !== "record") return null;
  if (type.closed.size > 0) return type.name;
  return type.fields.map((field) => unwritable(field.type)).find((name) => name !== null) ?? null;
};

const inputsOf = (fn: Fn): string[] => {
  const evaluator = createEvaluator();
  const found: string[] = [];
  let tries = 0;
  let letters = 0;
  for (const values of inputsFor(fn.parameters, 2, hintsOf([fn]))) {
    if (found.length >= INPUTS || letters > LETTERS || ++tries > TRIES) break;
    try {
      if (!evaluator.allows(fn, values)) continue;
      evaluator.run(fn, values);
    } catch (error) {
      if (error instanceof UnsafeRun || error instanceof LongRun) continue;
      if (!isThrown(error)) throw error;
    }
    const input = `[${values.map((value, at) => literal(toPlain(value), fn.parameters[at]?.type ?? ANY)).join(", ")}]`;
    letters += input.length;
    found.push(input);
  }
  return found;
};

interface Trial {
  fn: Fn;
  inputs: string[];
}

/** Why a binary stopped, from what it wrote to its error output: the code scriptc could not compile, or the error itself. */
const reasonIn = (errors: string): string => {
  const lines = errors.trim().split("\n");
  const line = lines.find((one) => one.startsWith("scriptc: not compiled: ")) ?? lines.at(-1) ?? "";
  return line === "" ? "" : `: ${line.replace(/^scriptc: not compiled: /, "").slice(0, 300)}`;
};

/** A program that prints one line for each answer. */
const programOf = (source: string, trials: Trial[]): string =>
  [
    '/// <reference lib="dom" />',
    `import { ${trials.map(({ fn }) => fn.name).join(", ")} } from ${JSON.stringify(source)};`,
    ...trials.flatMap(({ fn, inputs }, i) => [
      `const inputs${String(i)}: Parameters<typeof ${fn.name}>[] = [`,
      ...inputs.map((input) => `  ${input},`),
      "];",
      `for (const input of inputs${String(i)}) {`,
      '  let line = "";',
      "  try {",
      `    line = JSON.stringify(${fn.name}(${fn.parameters.map((_, at) => `input[${String(at)}]`).join(", ")})) ?? "undefined";`,
      "  } catch {",
      '    line = "throws";',
      "  }",
      "  console.log(line);",
      "}",
    ]),
    "",
  ].join("\n");

/**
 * Compiles `fns` of `source` and compares the binary with Node. They go in one
 * program, and in one each when scriptc does not take them together, so that
 * a function it refuses does not hide the others.
 */
export const compareBinary = async (source: string, fns: Fn[], scriptc: string): Promise<Compiled> => {
  const result: Compiled = { same: new Map(), differs: new Map(), skipped: new Map() };
  const compare = async (trials: Trial[]): Promise<void> => {
    if (trials.length === 0) return;
    const folder = mkdtempSync(join(tmpdir(), "light-prove-"));
    try {
      writeFileSync(join(folder, "main.ts"), programOf(source, trials));
      const built = await run(scriptc, ["build", "main.ts", "-o", join(folder, "main")], folder);
      if (built.code !== 0) {
        if (trials.length > 1) for (const trial of trials) await compare([trial]);
        else for (const { fn } of trials) result.skipped.set(fn, `the binary was not compared, as scriptc does not compile it: ${(built.errors + built.out).trim().split("\n").slice(0, 3).join(" ").slice(0, 300)}`);
        return;
      }
      const [node, binary] = await Promise.all([run(process.execPath, ["--no-warnings", "main.ts"], folder), run(join(folder, "main"), [], folder)]);
      if (binary.code !== 0 && trials.length > 1) {
        for (const trial of trials) await compare([trial]);
        return;
      }
      const reason = reasonIn(binary.errors);
      const ours = node.out.split("\n");
      const theirs = binary.out.split("\n");
      let line = 0;
      for (const { fn, inputs } of trials) {
        const wrong = inputs.findIndex((_, i) => ours[line + i] !== theirs[line + i]);
        const answer = (lines: string[]): string => lines[line + wrong] ?? "nothing";
        if (node.code !== 0) result.skipped.set(fn, `Node could not run it: ${node.errors.trim().slice(0, 200)}`);
        else if (wrong !== -1 && (binary.code !== 0 || answer(theirs) === "throws")) result.differs.set(fn, `the binary ${binary.code === 0 ? "throws" : "stops"} where Node answers ${answer(ours)} for ${fn.name}(${(inputs[wrong] ?? "").slice(1, -1)})${reason}`);
        else if (wrong !== -1) result.differs.set(fn, `the binary answers ${answer(theirs)} where Node answers ${answer(ours)} for ${fn.name}(${(inputs[wrong] ?? "").slice(1, -1)})`);
        else result.same.set(fn, inputs.length);
        line += inputs.length;
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
  const able: Fn[] = [];
  for (const fn of fns) {
    const name = fn.parameters.map((parameter) => unwritable(parameter.type)).find((found) => found !== null);
    if (typeof name === "string") result.skipped.set(fn, `the binary was not compared: a ${name} has more than plain fields`);
    else able.push(fn);
  }
  await compare(able.map((fn) => ({ fn, inputs: inputsOf(fn) })));
  return result;
};
