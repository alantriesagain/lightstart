/**
 * @file Runs the internal form one step at a time, stopping at the first
 * unsafe one. It finds inputs that break a function before Lean starts.
 */

import type { Expression, Fn, Loop, Statement, Theorem } from "../form.ts";

/** Why a run stopped being safe. */
export type Harm = "inexact" | "outside" | "zero";

/** The first unsafe step of a run, and where it is. */
export class UnsafeRun extends Error {
  readonly harm: Harm;
  readonly at: number;
  constructor(harm: Harm, at: number) {
    super(harm);
    this.harm = harm;
    this.at = at;
  }
}

/** A run that takes more steps than a quick test allows. */
export class LongRun extends Error {}

/** A value of the internal form; a rule may also meet what JavaScript gives for a read outside an array or a division by zero. */
export type Value = bigint | boolean | bigint[] | boolean[] | number | undefined;

type Values = Map<string, Value>;

const LARGEST = BigInt(Number.MAX_SAFE_INTEGER);
const STEPS = 20000;

const floorDivide = (a: bigint, b: bigint): bigint => (a % b !== 0n && a < 0n !== b < 0n ? a / b - 1n : a / b);

const byZero = (a: bigint): number => (a === 0n ? Number.NaN : a > 0n ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);

/** Runs functions and rules of one unit, with a budget of steps for each run. */
export const createEvaluator = (): { run: (fn: Fn, values: Value[]) => Value; allows: (fn: Fn, values: Value[]) => boolean; check: (theorem: Theorem, values: Value[]) => "holds" | "fails" | "outside"; spent: () => number } => {
  let left = STEPS;
  let spent = 0;
  const spend = (): void => {
    spent++;
    if (--left < 0) throw new LongRun();
  };

  const evaluate = (e: Expression, values: Values, rule: boolean): Value => {
    spend();
    const int = (part: Expression): bigint | number => {
      const value = evaluate(part, values, rule);
      return typeof value === "bigint" ? value : typeof value === "number" ? value : Number.NaN;
    };
    const list = (part: Expression): Array<bigint | boolean> => evaluate(part, values, rule) as Array<bigint | boolean>;
    switch (e.kind) {
      case "int":
        return BigInt(e.value);
      case "bool":
        return e.value;
      case "variable":
        return values.get(e.name);
      case "operation": {
        const a = int(e.left);
        const b = int(e.right);
        if (typeof a !== "bigint" || typeof b !== "bigint") return Number.NaN;
        if ((e.operator === "idiv" || e.operator === "rem") && b === 0n) {
          if (!rule) throw new UnsafeRun("zero", e.at);
          return e.operator === "rem" ? Number.NaN : byZero(a);
        }
        const result = e.operator === "add" ? a + b : e.operator === "sub" ? a - b : e.operator === "mul" ? a * b : e.operator === "idiv" ? floorDivide(a, b) : a % b;
        if (!rule && (result > LARGEST || result < -LARGEST)) throw new UnsafeRun("inexact", e.at);
        return result;
      }
      case "negate": {
        const value = int(e.value);
        return typeof value === "bigint" ? -value : -value;
      }
      case "absolute": {
        const value = int(e.value);
        return value < 0 ? (typeof value === "bigint" ? -value : -value) : value;
      }
      case "least":
      case "greatest": {
        const a = int(e.left);
        const b = int(e.right);
        if (typeof a !== "bigint" || typeof b !== "bigint") return Number.NaN;
        return (e.kind === "least" ? a < b : a > b) ? a : b;
      }
      case "length":
        return BigInt(list(e.array).length);
      case "item": {
        const array = list(e.array);
        const index = int(e.index);
        if (typeof index === "bigint" && index >= 0n && index < BigInt(array.length)) return array[Number(index)];
        if (!rule) throw new UnsafeRun("outside", e.at);
        return undefined;
      }
      case "compare": {
        const a = evaluate(e.left, values, rule) as bigint;
        const b = evaluate(e.right, values, rule) as bigint;
        return e.operator === "<" ? a < b : e.operator === "<=" ? a <= b : e.operator === ">" ? a > b : e.operator === ">=" ? a >= b : e.operator === "===" ? a === b : a !== b;
      }
      case "same":
        return evaluate(e.left, values, rule) === evaluate(e.right, values, rule);
      case "not":
        return evaluate(e.value, values, rule) !== true;
      case "and":
        return evaluate(e.left, values, rule) === true && evaluate(e.right, values, rule) === true;
      case "or":
        return evaluate(e.left, values, rule) === true || evaluate(e.right, values, rule) === true;
      case "choose":
        return evaluate(evaluate(e.test, values, rule) === true ? e.yes : e.no, values, rule);
      case "list":
        return e.items.map((item) => evaluate(item, values, rule)) as bigint[] | boolean[];
      case "sum":
        return (list(e.array) as bigint[]).reduce((total, item) => total + item, 0n);
      case "every":
        return list(e.array).every((item) => evaluate(e.body, new Map(values).set(e.item, item), rule) === true);
      case "some":
        return list(e.array).some((item) => evaluate(e.body, new Map(values).set(e.item, item), rule) === true);
      case "includes":
        return list(e.array).includes(evaluate(e.value, values, rule) as bigint);
    }
  };

  type Ended = { returned: Value } | null;

  const loop = (s: Loop, values: Values): Ended => {
    const turn = (item: Value): Ended => {
      values.set(s.variable.name, item);
      return block(s.body, values);
    };
    if (s.over.kind === "items") {
      for (const item of evaluate(s.over.array, values, false) as Array<bigint | boolean>) {
        const ended = turn(item);
        if (ended !== null) return ended;
      }
      return null;
    }
    const from = evaluate(s.over.from, values, false) as bigint;
    const to = evaluate(s.over.to, values, false) as bigint;
    const by = s.over.kind === "up" ? 1n : -1n;
    for (let i = from; by > 0n ? i < to : i > to; i += by) {
      spend();
      const ended = turn(i);
      if (ended !== null) return ended;
    }
    return null;
  };

  const block = (statements: Statement[], values: Values): Ended => {
    for (const s of statements) {
      spend();
      if (s.kind === "return") return { returned: evaluate(s.value, values, false) };
      if (s.kind === "assign") {
        const value = evaluate(s.value, values, false);
        values.set(s.variable.name, Array.isArray(value) ? ([...value] as bigint[] | boolean[]) : value);
      } else if (s.kind === "push") {
        (values.get(s.variable.name) as Value[]).push(evaluate(s.value, values, false));
      } else if (s.kind === "put") {
        const index = evaluate(s.index, values, false) as bigint;
        const value = evaluate(s.value, values, false);
        const array = values.get(s.variable.name) as Value[];
        if (index < 0n || index >= BigInt(array.length)) throw new UnsafeRun("outside", s.at);
        array[Number(index)] = value;
      } else {
        const ended = s.kind === "loop" ? loop(s, values) : block(evaluate(s.test, values, false) === true ? s.yes : s.no, values);
        if (ended !== null) return ended;
      }
    }
    return null;
  };

  const named = (fn: Fn, inputs: Value[]): Values => new Map(fn.parameters.map((parameter, i) => [parameter.name, inputs[i]]));
  const fits = (value: Value): boolean => (typeof value === "bigint" ? value <= LARGEST && value >= -LARGEST : typeof value !== "number" && value !== undefined);
  const allows = (fn: Fn, inputs: Value[]): boolean => inputs.every(fits) && fn.requires.every((rule) => evaluate(rule, named(fn, inputs), true) === true);
  const run = (fn: Fn, inputs: Value[]): Value => block(fn.body, named(fn, inputs))?.returned;

  return {
    spent: () => spent,
    run: (fn, inputs) => {
      left = STEPS;
      return run(fn, inputs);
    },
    allows: (fn, inputs) => {
      left = STEPS;
      return allows(fn, inputs);
    },
    check: (theorem, inputs) => {
      left = STEPS;
      const values: Values = new Map(theorem.parameters.map((parameter, i) => [parameter.name, inputs[i]]));
      for (const step of theorem.steps) {
        if (step.kind === "given") {
          if (evaluate(step.condition, values, true) !== true) return "outside";
          continue;
        }
        const given = step.values.map((e) => evaluate(e, values, true));
        if (!allows(step.fn, given)) return "outside";
        values.set(step.result.name, run(step.fn, given));
      }
      return evaluate(theorem.claim, values, true) === true ? "holds" : "fails";
    },
  };
};
