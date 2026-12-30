/**
 * @file Proves one source file: reads it with its proof file, tries many
 * inputs, writes the Lean file and has Lean check it.
 */

import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Fn, Place, Refused, Theorem, Unit } from "./form.ts";
import { checkLean, libraryKey } from "./lean/run.ts";
import type { Checked, Gap, Lean } from "./lean/run.ts";
import { FIRST_FACT, reachedBy, writeUnit } from "./lean/write.ts";
import type { Written } from "./lean/write.ts";
import { hashOf } from "./record.ts";
import type { Records } from "./record.ts";
import { createProject } from "./read/project.ts";
import { limited } from "./read/types.ts";
import { readProof, readSubjects } from "./read/proof.ts";
import { createSource, functionNames, readFunctions, readStrayMarks } from "./read/source.ts";
import { guessFacts } from "./try/guess.ts";
import { compareBinary } from "./try/binary.ts";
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
  /** How many answers of the native binary were the same as Node's; null when they were not compared. */
  binary: number | null;
}

/** Whether `path` can hold functions to prove, going by its text alone. */
export const mentionsProofs = (text: string): boolean => /@(?:proven|requires)\b/.test(text);

/** The proof file beside `source`, if there is one. Beside both `a.ts` and `a.js`, `a.proof.ts` is for the first. */
export const proofFileOf = (source: string): string | null => {
  const stem = source.replace(/\.[cm]?[jt]s$/, "");
  const names = source.endsWith("js") ? [`${stem}.proof.js`, ...(existsSync(`${stem}.ts`) ? [] : [`${stem}.proof.ts`])] : [`${stem}.proof.ts`];
  return names.find((file) => existsSync(file)) ?? null;
};

/** How a file is read. A survey takes every function of it and every `number` as a whole one, and never runs the file itself. */
export interface ReadOptions {
  survey?: boolean;
  /** The scriptc that compiles the functions, to compare the binary with Node. */
  scriptc?: string | null;
  /** The proofs recorded before: Lean is not asked again for those that still hold, and new ones are added. */
  records?: Records | null;
}

/** The largest number a survey tries: a function that states no limit is not blamed for sums beyond 2^53. */
const SURVEYED = 1000000;

/** Reads `source` and its proof file into the internal form. */
export const readUnit = (source: string, options: ReadOptions = {}): Unit => {
  const places: Place[] = [];
  const refused: Refused[] = [];
  const project = createProject(places, options.survey === true);
  const reader = createSource(project);
  const parsed = project.load(source);
  const proof = proofFileOf(source);
  const proofParsed = proof === null ? null : project.load(proof);
  const subjects = proofParsed === null ? new Map<string, string>() : readSubjects(proofParsed, basename(source));
  const asked = readFunctions(reader, parsed, new Set(options.survey === true ? functionNames(parsed) : subjects.values()), refused);
  if (options.survey === true) {
    for (const fn of asked) {
      fn.assumed = fn.parameters.map((parameter) => limited(parameter.type, SURVEYED));
      fn.throws = true;
    }
  } else readStrayMarks(parsed, refused);
  const theorems = proofParsed === null ? [] : readProof(project, reader, proofParsed, subjects, asked, refused);
  return { source, proof, places, functions: reader.functions, asked, theorems, refused, dropped: new Set() };
};

const HARMS: Record<string, (text: string) => string> = {
  inexact: (text) => `\`${text}\` leaves the exact whole-number range`,
  outside: (text) => `\`${text}\` reads or writes outside the array or string`,
  zero: (text) => `\`${text}\` divides by zero`,
  missing: (text) => `\`${text}\` is not there, or is not what the code takes it for`,
  cast: (text) => `\`${text}\` is not what its cast or type says`,
  inherited: (text) => `\`${text}\` reads what every object inherits`,
  thrown: (text) => `\`${text}\` is reached`,
  allowed: (text) => `\`${text}\` breaks what the function it calls requires`,
};

const GAPS: Record<string, (text: string) => string> = {
  exact: (text) => `could not prove that \`${text}\` stays in the exact whole-number range`,
  inside: (text) => `could not prove that \`${text}\` is inside the array or string`,
  zero: (text) => `could not prove that \`${text}\` never divides by zero`,
  present: (text) => `could not prove that \`${text}\` is there, rather than null, undefined or another type`,
  cast: (text) => `could not prove that \`${text}\` is what its cast or type says`,
  inherited: (text) => `could not prove that \`${text}\` never reads what every object inherits, such as "constructor"`,
  each: (text) => `could not prove that \`${text}\` is safe for every item`,
  thrown: (text) => `could not prove that \`${text}\` is never reached; if it may be, add @throws`,
  allowed: (text) => `could not prove that \`${text}\` gives the function it calls what it requires`,
  start: () => "could not prove that this loop's facts are true before its first turn",
  turn: () => "could not prove that this loop's facts stay true after a turn",
  ends: () => "could not prove that this loop ends; say what shrinks with decreases(...) in the proof file",
  result: () => "could not prove that the result is what its type says",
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

/** Checks what `written` holds. When that takes Lean too long, each proof gets a file and time of its own, so that a slow one does not take the others with it. */
const checkAll = async (lean: Lean, unit: Unit, written: Written): Promise<Checked> => {
  const together = await checkLean(lean, written.text, [...written.proofs.keys()]);
  if (!together.stopped || written.proofs.size === 1) return together;
  for (const [name, about] of written.proofs) {
    if (together.proven.has(name) || (together.gaps.get(name)?.length ?? 0) > 0) continue;
    const alone = writeUnit({ ...unit, asked: unit.asked.filter((fn) => fn === about), theorems: unit.theorems.filter((theorem) => theorem === about) });
    const [own] = [...alone.proofs.keys()];
    if (own === undefined) continue;
    const checked = await checkLean(lean, alone.text, [own]);
    if (checked.proven.has(own)) together.proven.add(name);
    together.gaps.set(name, checked.gaps.get(own) ?? []);
    together.trouble.push(...checked.trouble);
  }
  return together;
};

const ROUNDS = 6;

/**
 * Has Lean prove what the quick test did not break. The first round uses the
 * facts that follow from the code. Where that is not enough, later rounds add
 * facts guessed from runs, and leave out each one Lean cannot prove.
 */
const proveAll = async (source: string, unit: Unit, lean: Lean, results: Map<Fn | Theorem, Result>, placeAt: (at: number) => Place): Promise<void> => {
  const isLeft = (about: Fn | Theorem): boolean => results.get(about)?.outcome === "tested";
  const roots = (about: Fn | Theorem): Fn[] => ("steps" in about ? about.steps.flatMap((step) => (step.kind === "call" ? [step.fn] : [])) : [about]);
  let last = new Map<Fn | Theorem, Gap[]>();
  let guessed = false;
  for (let round = 0; round < ROUNDS; round++) {
    const written = writeUnit({ ...unit, asked: unit.asked.filter(isLeft), theorems: unit.theorems.filter(isLeft) });
    if (written.proofs.size === 0) break;
    const checked = await checkAll(lean, unit, written);
    if (checked.trouble.length > 0) throw new Error(`Lean could not read the file generated for ${source}; this is a fault in the tool:\n${checked.trouble.slice(0, 3).join("\n")}`);
    const dropped = new Set<number>();
    last = new Map();
    for (const [name, about] of written.proofs) {
      const result = results.get(about);
      if (result !== undefined && checked.proven.has(name)) result.outcome = "proven";
      else {
        const gaps = checked.gaps.get(name) ?? [];
        for (const gap of gaps) if (gap.at >= FIRST_FACT) dropped.add(gap.at);
        last.set(about, gaps.filter((gap) => gap.at < FIRST_FACT));
      }
    }
    for (const id of dropped) unit.dropped.add(id);
    const loops = [...last.keys()].flatMap((about) => [...reachedBy(roots(about))].flatMap((fn) => fn.loops));
    if (loops.length === 0) break;
    if (!guessed) {
      guessed = true;
      for (const about of last.keys()) for (const root of roots(about)) for (const [loop, facts] of guessFacts(root, [...reachedBy([root])].flatMap((fn) => fn.loops))) if (loop.guesses.length === 0) loop.guesses = facts;
      if (loops.some((loop) => loop.guesses.length > 0)) continue;
    }
    if (dropped.size === 0) break;
  }
  for (const [about, gaps] of last) {
    const result = results.get(about);
    if (result === undefined) continue;
    result.outcome = "unproven";
    const seen = new Set<string>();
    for (const gap of gaps) {
      const place = placeAt(gap.at);
      const text = GAPS[gap.goal]?.(short(place.text)) ?? "could not finish this proof";
      const key = `${place.file} ${String(place.line)} ${text}`;
      if (!seen.has(key)) result.notes.push({ place, text });
      seen.add(key);
    }
    if (result.notes.length === 0) result.notes.push({ place: result.place, text: "Lean ran out of time on this proof" });
  }
};

/** Compiles `fns` and marks as broken each one whose binary answers otherwise than Node. */
const compareAll = async (source: string, fns: Fn[], isExported: (fn: Fn) => boolean, scriptc: string, results: Map<Fn | Theorem, Result>): Promise<void> => {
  const compiled = await compareBinary(source, fns.filter(isExported), scriptc);
  for (const fn of fns) {
    const result = results.get(fn);
    if (result === undefined) continue;
    result.binary = compiled.same.get(fn) ?? null;
    const differs = compiled.differs.get(fn);
    if (differs !== undefined) result.outcome = "broken";
    const text = differs ?? (isExported(fn) ? compiled.skipped.get(fn) : "the binary was not compared, as the function is not exported");
    if (text !== undefined) result.notes.push({ place: result.place, text });
  }
};

/** Proves the marked functions and the theorems of `source`; without `lean`, only tries inputs. */
export const proveFile = async (source: string, lean: Lean | null, options: ReadOptions = {}): Promise<Result[]> => {
  const unit = readUnit(join(dirname(source), basename(source)), options);
  const placeAt = (at: number): Place => unit.places[at] ?? { file: source, line: 1, column: 1, text: "" };
  const refused: Result[] = unit.refused.map(({ name, at, reason }) => ({ kind: "function", name, place: placeAt(at), outcome: "refused", held: 0, binary: null, notes: [{ place: placeAt(at), text: reason }] }));
  if (unit.asked.length === 0) return refused;
  const real = options.survey === true ? {} : await loadModule(source);
  const results = new Map<Fn | Theorem, Result>();
  const record = (about: Fn | Theorem, kind: Result["kind"], name: string, tried: Tried): void => {
    const result: Result = { kind, name, place: placeAt(about.at), outcome: tried.broken === null ? "tested" : "broken", held: tried.held, binary: null, notes: [] };
    if (tried.broken !== null) {
      const { inputs, at, harm, detail } = tried.broken;
      const place = placeAt(at);
      const call = kind === "function" ? `${name}(${inputs})` : `(${inputs})`;
      result.notes.push({ place, text: harm === "claim" ? `false for ${call}` : harm === "differs" ? `${call}: ${detail}` : `${HARMS[harm]?.(short(place.text)) ?? harm} for ${call}` });
    } else if (tried.held === 0) {
      result.outcome = "unproven";
      result.notes.push({ place: result.place, text: tried.long > 0 ? "every input tried ran too long to follow, so it may never end" : "no input tried meets its conditions, so it may say nothing; check @requires and given" });
    }
    results.set(about, result);
  };
  for (const fn of unit.asked) {
    const own = real[fn.name];
    record(fn, "function", fn.name, tryFunction(fn, typeof own === "function" ? (own as (...values: unknown[]) => unknown) : null));
  }
  for (const theorem of unit.theorems) record(theorem, "theorem", theorem.title, tryTheorem(theorem));

  const { records } = options;
  const all = [...results.values()];
  const keyOf = (result: Result): string => (result.kind === "theorem" ? `"${result.name}"` : result.name);
  const hash = records ? hashOf(writeUnit(unit).text, libraryKey()) : "";
  const before = records?.read(source, hash);
  if (before !== undefined) for (const result of all) if (result.outcome === "tested" && before.has(keyOf(result))) result.outcome = "proven";
  if (lean !== null) await proveAll(source, unit, lean, results, placeAt);
  if (records && (lean !== null || all.some((result) => result.outcome === "proven"))) records.write(source, { hash, proven: all.map(keyOf).filter((key) => all.every((result) => keyOf(result) !== key || result.outcome === "proven")) });
  if (typeof options.scriptc === "string") await compareAll(source, unit.asked, (fn) => typeof real[fn.name] === "function", options.scriptc, results);
  return [...results.values(), ...refused];
};
