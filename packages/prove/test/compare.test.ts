// node-only
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import type { Fn, Type } from "../form.ts";
import { findLean, prepareLibrary } from "../lean/run.ts";
import { leanName, writeDefinitions } from "../lean/write.ts";
import { readUnit } from "../prove.ts";
import { LongRun, UnsafeRun, createEvaluator } from "../try/evaluate.ts";
import type { Value } from "../try/evaluate.ts";
import { inputsFor, toPlain } from "../try/inputs.ts";
import { example } from "./_helpers.ts";

const INPUTS = 10000;

const encode = (value: unknown): string => (Array.isArray(value) ? `[${value.map(encode).join(",")}` : value === true ? "T" : value === false ? "F" : Object.is(value, -0) ? "0" : String(value));

const READ: Record<Type, string> = { int: "readInt", bool: "readBool", ints: "readInts", bools: "readBools" };

const HELPERS = `
def readInt (s : String) : Int := s.toInt!
def readBool (s : String) : Bool := s == "T"
def readItems (s : String) : Array String := (((s.drop 1).toString.splitOn ",").filter (· ≠ "")).toArray
def readInts (s : String) : Array Int := (readItems s).map readInt
def readBools (s : String) : Array Bool := (readItems s).map readBool
class Shown (α : Type) where shown : α → String
instance : Shown Int := ⟨toString⟩
instance : Shown Bool := ⟨fun b => if b then "T" else "F"⟩
instance [Shown α] : Shown (Array α) := ⟨fun a => "[" ++ String.intercalate "," (a.toList.map Shown.shown)⟩
def showRun [Shown α] : Run α → String
  | .ok a => Shown.shown a
  | .error .inexact => "inexact" | .error .outside => "outside" | .error .zero => "zero"
`;

const lean = await findLean();
if (lean === null) {
  console.log("Lean is not installed: Lean and node were not compared");
} else {
  const path = await prepareLibrary(lean);
  const folder = mkdtempSync(join(tmpdir(), "light-compare-"));
  try {
    for (const file of ["split.ts", "small.ts", "shapes.ts", "broken.ts"]) {
      const unit = readUnit(example(file));
      const real = (await import(pathToFileURL(example(file)).href)) as Record<string, (...values: unknown[]) => unknown>;
      const evaluator = createEvaluator();
      const lines: string[] = [];
      const want: string[] = [];
      const about: Fn[] = [];
      let unsafe = 0;
      for (const fn of unit.functions) {
        const seen = new Set<string>();
        for (const values of inputsFor(fn.parameters, 7)) {
          if (seen.size >= INPUTS) break;
          const line = [fn.name, ...values.map((value) => encode(toPlain(value)))].join(" ");
          if (seen.has(line)) continue;
          let expected: string;
          try {
            evaluator.run(fn, values as Value[]);
            expected = encode(real[fn.name]?.(...values.map(toPlain)));
          } catch (error) {
            if (error instanceof LongRun) continue;
            if (!(error instanceof UnsafeRun)) throw error;
            expected = error.harm;
            unsafe++;
          }
          seen.add(line);
          lines.push(line);
          want.push(expected);
          about.push(fn);
        }
      }
      const cases = unit.functions.map((fn) => {
        const names = fn.parameters.map((_, i) => `x${String(i)}`);
        return `  | ["${fn.name}", ${names.join(", ")}] => showRun (${leanName(fn)} ${fn.parameters.map((p, i) => `(${READ[p.type]} x${String(i)})`).join(" ")})`;
      });
      const text = ["import Prove", "open Js", "set_option linter.unusedVariables false", ...writeDefinitions(unit), HELPERS, 'def answerLine (line : String) : String := match line.splitOn " " with', ...cases, '  | _ => "?"', "def main (args : List String) : IO Unit := do", "  for line in (← IO.FS.lines args.head!) do IO.println (answerLine line)", ""].join("\n");
      writeFileSync(join(folder, "Compare.lean"), text);
      writeFileSync(join(folder, "inputs.txt"), `${lines.join("\n")}\n`);
      const ran = spawnSync(lean.command, [...lean.before, "--run", "Compare.lean", "inputs.txt"], { cwd: folder, env: { ...process.env, LEAN_PATH: path }, encoding: "utf8", maxBuffer: 1 << 30 });
      const got = ran.stdout.split("\n");
      const differ = lines.findIndex((_, i) => got[i] !== want[i]);
      eq(`${file}: Lean answers as node does`, differ === -1 ? "every time" : `${lines[differ] ?? ""}: Lean ${got[differ] ?? ran.stderr.slice(0, 300)}, node ${want[differ] ?? ""}`, "every time");
      ok(`${file}: ${String(INPUTS)} inputs for each function`, new Set(about).size === unit.functions.length && lines.length === INPUTS * unit.functions.length);
      if (file === "broken.ts") ok("unsafe runs were compared too", unsafe > 1000);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
done();
