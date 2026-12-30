// node-only
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import type { Fn, Type, Value } from "../form.ts";
import { findLean, prepareLibrary } from "../lean/run.ts";
import { createTypes, fieldName } from "../lean/types.ts";
import { leanName, writeDefinitions } from "../lean/write.ts";
import { readUnit } from "../prove.ts";
import { shapeOf } from "../read/types.ts";
import { LongRun, UnsafeRun, createEvaluator, isThrown } from "../try/evaluate.ts";
import { hintsOf, inputsFor, toPlain } from "../try/inputs.ts";
import { example } from "./_helpers.ts";

const INPUTS = 3000;

const units = (text: string): number[] => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));

/** A value as the Lean side reads and writes it: a string is its units, and a value that may be missing is in an array. */
const encode = (value: unknown, type: Type): unknown => {
  switch (type.kind) {
    case "text":
      return units(value as string);
    case "list":
      return (value as unknown[]).map((item) => encode(item, type.item));
    case "maybe":
      return value === null ? "null" : value === undefined ? "undefined" : [encode(value, type.of)];
    case "record":
      return type.fields.map((field) => encode((value as Record<string, unknown>)[field.name], field.type));
    case "table":
      return Object.entries(value as Record<string, unknown>)
        .map(([key, item]) => [units(key), encode(item, type.item)])
        .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    case "any":
      if (value === null || value === undefined) return String(value);
      if (typeof value === "string") return ["text", units(value)];
      if (typeof value === "boolean") return ["bool", value];
      return typeof value === "number" ? (Number.isSafeInteger(value) ? ["whole", value] : ["number", value ? 1 : 0]) : Array.isArray(value) ? ["array"] : ["object"];
    default:
      return value === 0 ? 0 : value;
  }
};

const canonical = (value: unknown, type: Type): string => {
  const settle = (part: unknown, own: Type): unknown => {
    if (own.kind === "table") return (part as [unknown, unknown][]).map(([key, item]) => [key, settle(item, own.item)]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    if (own.kind === "list") return (part as unknown[]).map((item) => settle(item, own.item));
    if (own.kind === "maybe") return Array.isArray(part) ? [settle(part[0], own.of)] : part;
    if (own.kind === "record") return own.fields.map((field, i) => settle((part as unknown[])[i], field.type));
    return part;
  };
  return JSON.stringify(settle(value, type));
};

const HELPERS = `
open Lean (Json)
class Coded (α : Type) where
  read : Json → α
  show' : α → Json
def items (j : Json) : Array Json := j.getArr?.toOption.getD #[]
instance : Coded Int := ⟨fun j => j.getInt?.toOption.getD 0, fun z => .num z⟩
instance : Coded Bool := ⟨fun j => j == .bool true, .bool⟩
instance : Coded Unit := ⟨fun _ => (), fun _ => .null⟩
instance [Coded α] : Coded (Array α) := ⟨fun j => (items j).map Coded.read, fun a => .arr (a.map Coded.show')⟩
instance [Coded α] [Inhabited α] : Coded (Maybe α) := ⟨fun j => match j with
  | .arr a => .value (Coded.read (a.getD 0 .null)) | .str "null" => .null | _ => .undefined,
  fun | .value a => .arr #[Coded.show' a] | .null => .str "null" | .undefined => .str "undefined"⟩
instance [Coded α] : Coded (Table α) := ⟨fun j => ⟨(items j).toList.map fun e => (Coded.read ((items e).getD 0 .null), Coded.read ((items e).getD 1 .null))⟩,
  fun t => .arr (t.entries.toArray.map fun e => .arr #[Coded.show' e.1, Coded.show' e.2])⟩
instance : Coded Any := ⟨fun j => match (items j).getD 0 .null, (items j).getD 1 .null with
  | .str "text", v => .text (Coded.read v) | .str "bool", v => .bool (Coded.read v) | .str "whole", v => .whole (Coded.read v)
  | .str "number", v => .number (v.getNat?.toOption.getD 0) | .str "array", _ => .array 0 | .str "object", _ => .object 0
  | _, _ => if j == .str "null" then .null else .undefined,
  fun a => match a with
    | .text s => .arr #[.str "text", Coded.show' s]
    | .bool b => .arr #[.str "bool", .bool b]
    | .whole z => .arr #[.str "whole", .num z]
    | .number n => .arr #[.str "number", .num n]
    | .array _ => .arr #[.str "array"]
    | .object _ => .arr #[.str "object"]
    | .null => .str "null"
    | _ => .str "undefined"⟩
def showRun [Coded α] : Run α → String
  | .ok a => (Json.arr #[Coded.show' a]).compress
  | .error .thrown => "thrown" | .error .endless => "endless" | .error .memory => "memory" | .error _ => "unsafe"
`;

const run = (command: string, args: string[], cwd: string, path: string): Promise<{ out: string; error: string }> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, LEAN_PATH: path }, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let error = "";
    child.stdout.on("data", (part: Buffer) => out.push(part));
    child.stderr.on("data", (part: Buffer) => (error += part.toString()));
    child.on("close", () => resolve({ out: Buffer.concat(out).toString(), error }));
  });

const recordsIn = (type: Type): Array<Extract<Type, { kind: "record" }>> => (type.kind === "record" ? [...type.fields.flatMap((field) => recordsIn(field.type)), type] : type.kind === "list" || type.kind === "table" ? recordsIn(type.item) : type.kind === "maybe" ? recordsIn(type.of) : []);

const lean = await findLean();

const compare = async (file: string, command: NonNullable<typeof lean>, path: string, folder: string): Promise<void> => {
  const unit = readUnit(example(file));
  const real = (await import(pathToFileURL(example(file)).href)) as Record<string, (...values: unknown[]) => unknown>;
  const evaluator = createEvaluator();
  const lines: string[] = [];
  const want: string[] = [];
  const about: Fn[] = [];
  let unsafe = 0;
  for (const fn of unit.asked) {
    const seen = new Set<string>();
    let tries = 0;
    for (const values of inputsFor(fn.parameters, 7, hintsOf([fn]))) {
      if (seen.size >= INPUTS || ++tries > INPUTS * 3) break;
      const line = JSON.stringify([fn.name, ...values.map((value, i) => encode(toPlain(value), fn.parameters[i]?.type ?? { kind: "any" }))]);
      if (seen.has(line)) continue;
      let expected: string;
      try {
        evaluator.run(fn, values as Value[]);
        expected = JSON.stringify([encode(real[fn.name]?.(...values.map(toPlain)), fn.result)]);
      } catch (error) {
        if (error instanceof LongRun) continue;
        if (!(error instanceof UnsafeRun) && !isThrown(error)) throw error;
        expected = error instanceof UnsafeRun && error.harm !== "thrown" ? "unsafe" : "thrown";
        unsafe++;
      }
      seen.add(line);
      lines.push(line);
      want.push(expected);
      about.push(fn);
    }
  }
  const types = createTypes();
  const definitions = writeDefinitions(unit, types);
  const written = new Set<string>();
  const coders = unit.asked
    .flatMap((fn) => [...fn.parameters.map((parameter) => parameter.type), fn.result])
    .flatMap(recordsIn)
    .flatMap((type) => {
      if (written.has(shapeOf(type))) return [];
      written.add(shapeOf(type));
      return [`instance : Coded ${types.name(type)} := ⟨fun j => ${types.make(type, (field) => `(Coded.read ((items j).getD ${String(type.fields.indexOf(field))} .null))`)}, fun x => .arr #[${type.fields.map((field) => `Coded.show' x.${fieldName(field.name)}`).join(", ")}]⟩`];
    });
  const cases = unit.asked.map((fn) => `  | .str "${fn.name}" => showRun (${leanName(fn)} ${fn.parameters.map((_, i) => `(Coded.read (j.getD ${String(i + 1)} .null))`).join(" ")})`);
  const text = ["import Prove", "open Js", "set_option linter.unusedVariables false", ...definitions, HELPERS, ...coders, "def answerLine (line : String) : String :=", "  let j := items ((Json.parse line).toOption.getD .null)", "  match j.getD 0 .null with", ...cases, '  | _ => "?"', "def main (args : List String) : IO Unit := do", "  for line in (← IO.FS.lines args.head!) do IO.println (answerLine line)", ""].join("\n");
  const name = file.replace(".ts", "");
  writeFileSync(join(folder, `${name}.lean`), text);
  writeFileSync(join(folder, `${name}.txt`), `${lines.join("\n")}\n`);
  const { out, error } = await run(command.command, [...command.before, "--run", `${name}.lean`, `${name}.txt`], folder, path);
  const got = out.split("\n");
  const answer = (i: number, line: string | undefined): string => {
    if (line?.startsWith("[") !== true) return line ?? "";
    const result = about[i]?.result ?? { kind: "any" };
    return canonical((JSON.parse(line) as unknown[])[0], result);
  };
  const differ = lines.findIndex((_, i) => answer(i, got[i]) !== answer(i, want[i]));
  eq(`${file}: Lean answers as node does`, differ === -1 ? "every time" : `${lines[differ] ?? ""}: Lean ${got[differ] === "" || got[differ] === undefined ? (error + out).slice(0, 600) : got[differ]}, node ${want[differ] ?? ""}`, "every time");
  ok(`${file}: every function was compared on many inputs`, unit.refused.length === 0 && unit.asked.every((fn) => about.filter((own) => own === fn).length > (fn.parameters.length === 0 ? 0 : 2)));
  if (file === "broken.ts") ok("unsafe runs were compared too", unsafe > 1000);
};

if (lean === null) {
  console.log("Lean is not installed: Lean and node were not compared");
} else {
  const path = await prepareLibrary(lean);
  const folder = mkdtempSync(join(tmpdir(), "light-compare-"));
  try {
    await Promise.all(["split.ts", "small.ts", "shapes.ts", "broken.ts"].map((file) => compare(file, lean, path, folder)));
    await Promise.all(["texts.ts", "objects.ts", "loops.ts", "numbers.ts", "ranges.ts"].map((file) => compare(file, lean, path, folder)));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
done();
