/**
 * @file The quick test: many inputs, before Lean and without it. It looks for
 * an input that breaks a function or a theorem, and checks that the internal
 * form gives the answer the real function gives.
 */

import type { Fn, Theorem, Value } from "../form.ts";
import { same } from "../index.ts";
import { LongRun, UnsafeRun, createEvaluator, isThrown } from "./evaluate.ts";
import type { Harm } from "./evaluate.ts";
import { hintsOf, inputsFor, show, toPlain } from "./inputs.ts";

/** What a quick test found: how many inputs held, how many ran too long to follow, and the first that broke it. */
export interface Tried {
  held: number;
  long: number;
  broken: { inputs: string; at: number; harm: Harm | "claim" | "differs"; detail: string } | null;
}

const ALLOWED = 2000;
const TRIES = 40000;
const STEPS = 3000000;

const evaluator = createEvaluator();

const tryInputs = (parameters: Fn["parameters"], fns: Fn[], check: (values: Value[]) => Tried["broken"] | "held" | "outside"): Tried => {
  let held = 0;
  let long = 0;
  let tries = 0;
  const before = evaluator.spent();
  for (const values of inputsFor(parameters, 1, hintsOf(fns))) {
    if (held >= ALLOWED || ++tries > TRIES || evaluator.spent() - before > STEPS) break;
    try {
      const found = check(values);
      if (found === "held") held++;
      else if (found !== "outside" && found !== null) return { held, long, broken: found };
    } catch (error) {
      if (error instanceof UnsafeRun) return { held, long, broken: { inputs: values.map(show).join(", "), at: error.at, harm: error.harm, detail: "" } };
      if (!(error instanceof LongRun)) throw error;
      long++;
    }
  }
  return { held, long, broken: null };
};

const calls = (real: (...values: unknown[]) => unknown, values: Value[]): { answer: unknown } | { thrown: unknown } => {
  try {
    return { answer: real(...values.map(toPlain)) };
  } catch (thrown) {
    return { thrown };
  }
};

/** Tries `fn`, against the real function when there is one to call. */
export const tryFunction = (fn: Fn, real: ((...values: unknown[]) => unknown) | null): Tried =>
  tryInputs(fn.parameters.map((parameter, i) => ({ ...parameter, type: fn.assumed?.[i] ?? parameter.type })), [fn], (values) => {
    if (!evaluator.allows(fn, values)) return "outside";
    const inputs = values.map(show).join(", ");
    let mine: Value | null = null;
    let thrown = false;
    try {
      mine = evaluator.run(fn, values);
    } catch (error) {
      if (!isThrown(error)) throw error;
      thrown = true;
    }
    if (real === null) return "held";
    const answer = calls(real, values);
    if ("thrown" in answer) return thrown ? "held" : { inputs, at: fn.at, harm: "differs", detail: `the tool reads it as ${show(mine)}, and it throws ${String(answer.thrown)}` };
    return !thrown && same(toPlain(mine), answer.answer) ? "held" : { inputs, at: fn.at, harm: "differs", detail: `the tool reads it as ${thrown ? "a throw" : show(mine)}, and it answers ${JSON.stringify(answer.answer)}` };
  });

/** Tries `theorem`. */
export const tryTheorem = (theorem: Theorem): Tried =>
  tryInputs(
    theorem.parameters,
    theorem.steps.flatMap((step) => (step.kind === "call" ? [step.fn] : [])),
    (values) => {
      const found = evaluator.check(theorem, values);
      if (found === "holds") return "held";
      return found === "outside" ? "outside" : { inputs: values.map(show).join(", "), at: theorem.at, harm: "claim", detail: "" };
    },
  );
