/**
 * @file Proves one source file: reads it with its proof file, tries many
 * inputs, writes the Lean file and has Lean check it.
 */

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Fn, Place, Refused, Theorem, Unit } from "./form.ts";
import { checkLean } from "./lean/run.ts";
import type { Lean } from "./lean/run.ts";
import { writeUnit } from "./lean/write.ts";
import { readProof, readSubjects } from "./read/proof.ts";
import { parseFile, readFunctions, readStrayMarks } from "./read/source.ts";
import { tryFunction, tryTheorem } from "./try/try.ts";
import type { Tried } from "./try/try.ts";

/**
 * How a function or theorem ended. `tested` means that no input broke it and
 * Lean was not asked, so nothing is proven.
 */
export type Outcome = "proven" | "broken" | "unproven" | "refused" | "tested";

/** What is known about one function or theorem. */
export interface Result {
  kind: "function" | "theorem";
  name: string;
  place: Place;
  outcome: Outcome;
  held: number;
  notes: Array<{ place: Place; text: string }>;
}

/** Whether `path` can hold functions to prove, going by its text alone. */
export const mentionsProofs = (text: string): boolean => /@(?:proven|requires)\b/.test(text);

/** The proof file beside `source`, if there is one. Beside both `a.ts` and `a.js`, `a.proof.ts` is for the first. */
export const proofFileOf = (source: string): string | null => {
  const stem = source.replace(/\.[cm]?[jt]s$/, "");
  const names = source.endsWith("js") ? [`${stem}.proof.js`, ...(existsSync(`${stem}.ts`) ? [] : [`${stem}.proof.ts`])] : [`${stem}.proof.ts`];
  return names.find((file) => existsSync(file)) ?? null;
};

/** Reads `source` and its proof file into the internal form. */
export const readUnit = (source: string): Unit => {
  const places: Place[] = [];
  const refused: Refused[] = [];
  const parsed = parseFile(source, readFileSync(source, "utf8"), places);
  const proof = proofFileOf(source);
  const proofParsed = proof === null ? null : parseFile(proof, readFileSync(proof, "utf8"), places);
  const subjects = proofParsed === null ? new Map<string, string>() : readSubjects(proofParsed, basename(source));
  const functions = readFunctions(parsed, new Set(subjects.values()), refused);
  readStrayMarks(parsed, refused);
  const theorems = proofParsed === null ? [] : readProof(proofParsed, subjects, functions, refused);
  return { source, proof, places, functions, theorems, refused };
};

const HARMS: Record<string, (text: string) => string> = {
  inexact: (text) => `\`${text}\` leaves the exact whole-number range`,
  outside: (text) => `\`${text}\` reads or writes outside the array`,
  zero: (text) => `\`${text}\` divides by zero`,
};

const GAPS: Record<string, (text: string) => string> = {
  exact: (text) => `could not prove that \`${text}\` stays in the exact whole-number range`,
  inside: (text) => `could not prove that \`${text}\` is inside the array`,
  zero: (text) => `could not prove that \`${text}\` never divides by zero`,
  start: () => "could not prove that this loop's facts are true before its first turn",
  turn: () => "could not prove that this loop's facts stay true after a turn",
  result: () => "could not prove that the result is an exact whole number",
  claim: () => "could not prove this from the code and the loop facts",
};

const short = (text: string): string => (text.length > 70 ? `${text.slice(0, 67)}...` : text);

/** The exported functions of the real module, or none when it cannot be loaded. */
const loadModule = async (source: string): Promise<Record<string, unknown>> => {
  try {
    return (await import(pathToFileURL(source).href)) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/** Proves the marked functions and the theorems of `source`; without `lean`, only tries inputs. */
export const proveFile = async (source: string, lean: Lean | null): Promise<Result[]> => {
  const unit = readUnit(join(dirname(source), basename(source)));
  const placeAt = (at: number): Place => unit.places[at] ?? { file: source, line: 1, column: 1, text: "" };
  const refused: Result[] = unit.refused.map(({ name, at, reason }) => ({ kind: "function", name, place: placeAt(at), outcome: "refused", held: 0, notes: [{ place: placeAt(at), text: reason }] }));
  if (unit.functions.length === 0) return refused;
  const real = await loadModule(source);
  const results = new Map<Fn | Theorem, Result>();
  const record = (about: Fn | Theorem, kind: Result["kind"], name: string, tried: Tried): void => {
    const result: Result = { kind, name, place: placeAt(about.at), outcome: tried.broken === null ? "tested" : "broken", held: tried.held, notes: [] };
    if (tried.broken !== null) {
      const { inputs, at, harm, detail } = tried.broken;
      const place = placeAt(at);
      const call = kind === "function" ? `${name}(${inputs})` : `(${inputs})`;
      result.notes.push({ place, text: harm === "claim" ? `false for ${call}` : harm === "differs" ? `${call}: ${detail}` : `${HARMS[harm]?.(short(place.text)) ?? harm} for ${call}` });
    } else if (tried.held === 0) {
      result.outcome = "unproven";
      result.notes.push({ place: result.place, text: "no input tried meets its conditions, so it may say nothing; check @requires and given" });
    }
    results.set(about, result);
  };
  for (const fn of unit.functions) {
    const own = real[fn.name];
    record(fn, "function", fn.name, tryFunction(fn, typeof own === "function" ? (own as (...values: unknown[]) => unknown) : null));
  }
  for (const theorem of unit.theorems) record(theorem, "theorem", theorem.title, tryTheorem(theorem));

  if (lean !== null) {
    const written = writeUnit({ ...unit, theorems: unit.theorems.filter((theorem) => results.get(theorem)?.outcome === "tested") });
    const checked = await checkLean(lean, written.text, [...written.proofs.keys()]);
    if (checked.trouble.length > 0) throw new Error(`Lean could not read the file generated for ${source}; this is a fault in the tool:\n${checked.trouble.slice(0, 3).join("\n")}`);
    for (const [name, about] of written.proofs) {
      const result = results.get(about);
      if (result === undefined || result.outcome !== "tested") continue;
      result.outcome = checked.proven.has(name) ? "proven" : "unproven";
      const seen = new Set<string>();
      for (const gap of checked.gaps.get(name) ?? []) {
        const place = placeAt(gap.at);
        const text = GAPS[gap.goal]?.(short(place.text)) ?? "could not finish this proof";
        const key = `${String(gap.at)} ${text}`;
        if (!seen.has(key)) result.notes.push({ place, text });
        seen.add(key);
      }
      if (result.outcome === "unproven" && result.notes.length === 0) result.notes.push({ place: result.place, text: "Lean did not finish this proof" });
    }
  }
  return [...results.values(), ...refused];
};
