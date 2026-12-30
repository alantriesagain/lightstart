/**
 * @file The quick test: many inputs, before Lean and without it. It looks for
 * an input that breaks a function or a theorem, and checks that the internal
 * form gives the answer the real function gives.
 */

import type { Fn, Theorem } from "../form.ts";
import { LongRun, UnsafeRun, createEvaluator } from "./evaluate.ts";
import type { Harm, Value } from "./evaluate.ts";
import { inputsFor, show, toPlain } from "./inputs.ts";

/** What a quick test found: how many inputs held, and the first that did not. */
export interface Tried {
  held: number;
  broken: { inputs: string; at: number; harm: Harm | "claim" | "differs"; detail: string } | null;
}

const ALLOWED = 2000;
const TRIES = 40000;
const STEPS = 3000000;

const evaluator = createEvaluator();

const tryInputs = (parameters: Fn["parameters"], check: (values: Value[]) => Tried["broken"] | "held" | "outside"): Tried => {
  let held = 0;
  let tries = 0;
  const before = evaluator.spent();
  for (const values of inputsFor(parameters, 1)) {
    if (held >= ALLOWED || ++tries > TRIES || evaluator.spent() - before > STEPS) break;
    try {
      const found = check(values);
      if (found === "held") held++;
      else if (found !== "outside" && found !== null) return { held, broken: found };
    } catch (error) {
      if (error instanceof UnsafeRun) return { held, broken: { inputs: values.map(show).join(", "), at: error.at, harm: error.harm, detail: "" } };
      if (!(error instanceof LongRun)) throw error;
    }
  }
  return { held, broken: null };
};

const equal = (mine: unknown, real: unknown): boolean => (Array.isArray(mine) && Array.isArray(real) ? mine.length === real.length && mine.every((item, i) => equal(item, real[i])) : mine === real);

/** Tries `fn`, against the real function when there is one to call. */
export const tryFunction = (fn: Fn, real: ((...values: unknown[]) => unknown) | null): Tried =>
  tryInputs(fn.parameters, (values) => {
    if (!evaluator.allows(fn, values)) return "outside";
    const mine = evaluator.run(fn, values);
    if (real === null) return "held";
    const answer = real(...values.map(toPlain));
    return equal(toPlain(mine), answer) ? "held" : { inputs: values.map(show).join(", "), at: fn.at, harm: "differs", detail: `the tool reads it as ${show(mine)}, and it answers ${JSON.stringify(answer)}` };
  });

/** Tries `theorem`. */
export const tryTheorem = (theorem: Theorem): Tried =>
  tryInputs(theorem.parameters, (values) => {
    const found = evaluator.check(theorem, values);
    if (found === "holds") return "held";
    return found === "outside" ? "outside" : { inputs: values.map(show).join(", "), at: theorem.at, harm: "claim", detail: "" };
  });
