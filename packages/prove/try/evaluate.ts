/**
 * @file Runs the internal form one step at a time, stopping at the first
 * unsafe one. It finds inputs that break a function before Lean starts.
 */

import type { Expression, Fn, Loop, Statement, Theorem, Type, Value } from "../form.ts";
import { shapeOf, typeOf } from "../read/types.ts";

/** Why a run stopped being safe. */
export type Harm = "inexact" | "outside" | "zero" | "missing" | "cast" | "inherited" | "thrown" | "allowed";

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

/** A `throw` of the source. */
class Thrown extends Error {
  readonly at: number;
  constructor(at: number) {
    super("thrown");
    this.at = at;
  }
}

type Values = Map<string, Value>;

const LARGEST = BigInt(Number.MAX_SAFE_INTEGER);
const STEPS = 20000;

/** What every object has without being given it. */
export const INHERITED = Object.getOwnPropertyNames(Object.prototype);

const floorDivide = (a: bigint, b: bigint): bigint => (a % b !== 0n && a < 0n !== b < 0n ? a / b - 1n : a / b);

const isWhole = (value: Value): value is bigint => typeof value === "bigint" && value <= LARGEST && value >= -LARGEST;

/** Whether `value` is one that `type` allows. */
export const fits = (value: Value, type: Type): boolean => {
  switch (type.kind) {
    case "int":
      return isWhole(value) && (type.range === undefined || (value >= type.range[0] && value <= type.range[1])) && (type.values === null || type.values.includes(Number(value)));
    case "bool":
      return typeof value === "boolean";
    case "text":
      return typeof value === "string" && (type.values === null || type.values.includes(value));
    case "list":
      return Array.isArray(value) && value.every((item) => fits(item, type.item));
    case "maybe":
      return value === null ? type.null : value === undefined ? type.undefined : fits(value, type.of);
    case "table":
      return value instanceof Map && [...value.values()].every((item) => fits(item, type.item));
    case "record":
      return typeof value === "object" && value !== null && type.fields.every((field) => fits((value as Record<string, Value>)[field.name], field.type));
    case "any":
      return true;
    case "never":
      return false;
  }
};

/** Whether two values of the internal form are the same at every depth. */
export const alike = (a: Value, b: Value): boolean => {
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([key, value]) => b.has(key) && alike(value, b.get(key)));
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => alike(item, b[i]));
  const left = a as Record<string, Value>;
  const right = b as Record<string, Value>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => alike(left[key], right[key]));
};

const kindOf = (value: Value): string => (typeof value === "bigint" ? "number" : typeof value);

/** Runs functions and rules of one unit, with a budget of steps for each run. */
export interface Evaluator {
  run: (fn: Fn, values: Value[]) => Value;
  allows: (fn: Fn, values: Value[]) => boolean;
  check: (theorem: Theorem, values: Value[]) => "holds" | "fails" | "outside";
  /** The value of an expression with no variables. */
  value: (e: Expression) => Value;
  spent: () => number;
}

/** Makes an evaluator; `watch` sees the variables before each turn of a loop and after the last. */
export const createEvaluator = (watch?: (loop: Loop, values: Map<string, Value>) => void): Evaluator => {
  let left = STEPS;
  let spent = 0;
  const spend = (): void => {
    spent++;
    if (--left < 0) throw new LongRun();
  };

  const convert = (value: Value, type: Type): Value => {
    if (type.kind === "maybe") return value === null || value === undefined ? value : convert(value, type.of);
    if (type.kind === "list") return (value as Value[]).map((item) => convert(item, type.item));
    if (type.kind === "record") return type.tuple ? (value as Value[]).map((item, i) => convert(item, type.fields[i]?.type ?? type)) : Object.fromEntries(type.fields.map((field) => [field.name, convert((value as Record<string, Value>)[field.name], field.type)]));
    return value;
  };

  const evaluate = (e: Expression, values: Values, rule: boolean): Value => {
    spend();
    const of = (part: Expression): Value => evaluate(part, values, rule);
    const int = (part: Expression): bigint => of(part) as bigint;
    const list = (part: Expression): Value[] => of(part) as Value[];
    const each = (part: Extract<Expression, { kind: "every" | "some" | "map" | "filter" | "find" | "findIndex" }>, item: Value): Value => evaluate(part.body, new Map(values).set(part.item.name, item), rule);
    switch (e.kind) {
      case "int":
        return BigInt(e.value);
      case "bool":
      case "text":
        return e.value;
      case "nothing":
        return e.value === "null" ? null : undefined;
      case "variable":
        return values.get(e.name);
      case "constant":
        return e.constant.value;
      case "operation": {
        const a = int(e.left);
        const b = int(e.right);
        if ((e.operator === "idiv" || e.operator === "rem" || e.operator === "ceil" || e.operator === "trunc") && b === 0n) throw new UnsafeRun("zero", e.at);
        const result = e.operator === "add" ? a + b : e.operator === "sub" ? a - b : e.operator === "mul" ? a * b : e.operator === "idiv" ? floorDivide(a, b) : e.operator === "ceil" ? -floorDivide(-a, b) : e.operator === "trunc" ? a / b : a % b;
        if (!rule && !isWhole(result)) throw new UnsafeRun("inexact", e.at);
        return result;
      }
      case "bits": {
        const a = int(e.left);
        const b = int(e.right);
        const shift = b & 31n;
        const low = (value: bigint): bigint => BigInt.asIntN(32, value);
        switch (e.operator) {
          case "bitand":
            return low(a & b);
          case "bitor":
            return low(a | b);
          case "bitxor":
            return low(a ^ b);
          case "shl":
            return low(a << shift);
          case "shr":
            return low(a) >> shift;
          case "ushr":
            return BigInt.asUintN(32, a) >> shift;
          case "imul":
            return low(a * b);
        }
        break;
      }
      case "negate":
        return -int(e.value);
      case "absolute": {
        const value = int(e.value);
        return value < 0n ? -value : value;
      }
      case "least":
      case "greatest": {
        const a = int(e.left);
        const b = int(e.right);
        return (e.kind === "least" ? a < b : a > b) ? a : b;
      }
      case "length":
        return BigInt((of(e.of) as Value[] | string).length);
      case "item": {
        const from = of(e.of) as Value[] | string;
        const index = int(e.index);
        if (index < 0n || index >= BigInt(from.length)) throw new UnsafeRun("outside", e.at);
        return typeof from === "string" ? BigInt(from.charCodeAt(Number(index))) : from[Number(index)];
      }
      case "letter": {
        const from = of(e.of) as string;
        const index = int(e.index);
        if (index < 0n || index >= BigInt(from.length)) throw new UnsafeRun("outside", e.at);
        return from[Number(index)];
      }
      case "peek": {
        const from = of(e.of) as Value[] | string;
        const index = int(e.index);
        const at = e.back && index < 0n ? index + BigInt(from.length) : index;
        return at < 0n || at >= BigInt(from.length) ? undefined : from[Number(at)];
      }
      case "field": {
        const from = of(e.of);
        return Array.isArray(from) ? from[Number(e.name)] : (from as Record<string, Value>)[e.name];
      }
      case "record": {
        const fields = e.fields.map((field): [string, Value] => [field.name, of(field.value)]);
        return e.type.kind === "record" && e.type.tuple ? fields.map(([, value]) => value) : Object.fromEntries(fields);
      }
      case "table": {
        const table = new Map(e.over === null ? [] : (of(e.over) as Map<string, Value>));
        for (const entry of e.entries) {
          const key = of(entry.key) as string;
          table.set(key, of(entry.value));
        }
        return table;
      }
      case "entry": {
        const table = of(e.of) as Map<string, Value>;
        const key = of(e.key) as string;
        if (!table.has(key) && !e.own && INHERITED.includes(key)) throw new UnsafeRun("inherited", e.at);
        return table.get(key);
      }
      case "wrap":
      case "as":
        return of(e.value);
      case "convert":
        return shapeOf(typeOf(e.value)) === shapeOf(e.type) ? of(e.value) : convert(of(e.value), e.type);
      case "unwrap": {
        const value = of(e.value);
        const from = typeOf(e.value);
        if (from.kind === "any" ? !fits(value, e.type) : value === null || value === undefined) throw new UnsafeRun("missing", e.at);
        return value;
      }
      case "cast": {
        const value = of(e.value);
        if (e.type.kind === "text" && e.type.values === null ? value === "__proto__" : !fits(value, e.type)) throw new UnsafeRun("cast", e.at);
        return value;
      }
      case "missing": {
        const value = of(e.value);
        return e.which === "either" ? value === null || value === undefined : e.which === "null" ? value === null : value === undefined;
      }
      case "typeof": {
        const value = of(e.value);
        if (e.word === "true") return Boolean(value);
        return e.word === "whole" ? isWhole(value) : e.word === "array" ? Array.isArray(value) : kindOf(value) === e.word;
      }
      case "compare": {
        const a = int(e.left);
        const b = int(e.right);
        return e.operator === "<" ? a < b : e.operator === "<=" ? a <= b : e.operator === ">" ? a > b : e.operator === ">=" ? a >= b : e.operator === "===" ? a === b : a !== b;
      }
      case "same":
        return alike(of(e.left), of(e.right));
      case "not":
        return of(e.value) !== true;
      case "and":
        return of(e.left) === true && of(e.right) === true;
      case "or":
        return of(e.left) === true || of(e.right) === true;
      case "choose":
        return of(of(e.test) === true ? e.yes : e.no);
      case "list":
        return e.items.map(of);
      case "concat": {
        const a = of(e.left);
        const b = of(e.right);
        return typeof a === "string" ? a + (b as string) : [...(a as Value[]), ...(b as Value[])];
      }
      case "slice": {
        const from = of(e.of) as Value[] | string;
        const start = Number(int(e.from));
        const end = e.to === null ? undefined : Number(int(e.to));
        return typeof from === "string" ? (e.swaps ? from.substring(start, end) : from.slice(start, end)) : from.slice(start, end);
      }
      case "starts":
        return (of(e.of) as string).startsWith(of(e.part) as string);
      case "ends":
        return (of(e.of) as string).endsWith(of(e.part) as string);
      case "contains":
        return (of(e.of) as string).includes(of(e.part) as string);
      case "position": {
        const from = of(e.of) as string;
        const part = of(e.part) as string;
        return BigInt(e.last ? from.lastIndexOf(part) : from.indexOf(part));
      }
      case "split":
        return (of(e.of) as string).split(of(e.by) as string);
      case "joined":
        return (list(e.of) as string[]).join(of(e.by) as string);
      case "show":
        return String(of(e.value));
      case "hidden":
        return e.hidden.run(of(e.value) as string);
      case "codes": {
        const from = of(e.of) as string;
        return Array.from({ length: from.length }, (_, i) => BigInt(from.charCodeAt(i)));
      }
      case "sum":
        return (list(e.of) as bigint[]).reduce((total, item) => total + item, 0n);
      case "includes": {
        const items = list(e.of);
        const value = of(e.value);
        return items.some((item) => alike(item, value));
      }
      case "every":
        return list(e.of).every((item) => each(e, item) === true);
      case "some":
        return list(e.of).some((item) => each(e, item) === true);
      case "map":
        return list(e.of).map((item) => each(e, item));
      case "filter":
        return list(e.of).filter((item) => each(e, item) === true);
      case "find":
        return list(e.of).find((item) => each(e, item) === true);
      case "findIndex":
        return BigInt(list(e.of).findIndex((item) => each(e, item) === true));
      case "call": {
        const inputs = e.values.map(of);
        if (!allows(e.fn, inputs)) throw new UnsafeRun("allowed", e.at);
        return run(e.fn, inputs);
      }
    }
    return undefined;
  };

  type Ended = { returned: Value } | "break" | "continue" | null;

  const loop = (s: Loop, values: Values): Ended => {
    const { over } = s;
    const leaves = (ended: Ended): boolean => ended !== null && ended !== "continue";
    const after = (ended: Ended): Ended => (ended === "break" ? null : ended);
    if (over.kind === "while") {
      watch?.(s, values);
      while (evaluate(over.test, values, false) === true) {
        const ended = block(s.body, values);
        if (leaves(ended)) return after(ended);
        watch?.(s, values);
      }
      return null;
    }
    const from = evaluate(over.from, values, false) as bigint;
    const to = evaluate(over.to, values, false) as bigint;
    const by = over.kind === "up" ? 1n : -1n;
    for (let i = from; by > 0n ? i < to : i > to; i += by) {
      spend();
      values.set(over.variable.name, i);
      watch?.(s, values);
      const ended = block(s.body, values);
      if (leaves(ended)) return after(ended);
    }
    if (watch !== undefined) {
      values.set(over.variable.name, by > 0n === from < to ? to : from);
      watch(s, values);
    }
    return null;
  };

  const block = (statements: Statement[], values: Values): Ended => {
    for (const s of statements) {
      spend();
      if (s.kind === "return") return { returned: evaluate(s.value, values, false) };
      if (s.kind === "throw") throw new Thrown(s.at);
      if (s.kind === "break" || s.kind === "continue") return s.kind;
      if (s.kind === "assign") {
        const value = evaluate(s.value, values, false);
        values.set(s.variable.name, Array.isArray(value) ? [...value] : value);
      } else if (s.kind === "evaluate") evaluate(s.value, values, false);
      else if (s.kind === "push") (values.get(s.variable.name) as Value[]).push(evaluate(s.value, values, false));
      else if (s.kind === "put") {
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

  /** A rule's answer: true, false, or null where it has no value, as `list[0]` has none in an empty array. */
  const answer = (e: Expression, values: Values): boolean | null => {
    try {
      return evaluate(e, values, true) === true;
    } catch (error) {
      if (error instanceof UnsafeRun) return null;
      throw error;
    }
  };

  const named = (fn: Fn, inputs: Value[]): Values => new Map(fn.parameters.map((parameter, i) => [parameter.name, inputs[i]]));
  const allows = (fn: Fn, inputs: Value[]): boolean => inputs.every((input, i) => fits(input, fn.parameters[i]?.type ?? { kind: "never" })) && fn.requires.every((rule) => answer(rule, named(fn, inputs)) === true);
  const run = (fn: Fn, inputs: Value[]): Value => {
    const ended = block(fn.body, named(fn, inputs));
    return typeof ended === "object" && ended !== null ? ended.returned : undefined;
  };
  const start = <T>(work: () => T): T => {
    left = STEPS;
    return work();
  };

  return {
    spent: () => spent,
    value: (e) => start(() => evaluate(e, new Map(), false)),
    run: (fn, inputs) =>
      start(() => {
        try {
          return run(fn, inputs);
        } catch (error) {
          if (error instanceof Thrown && !fn.throws) throw new UnsafeRun("thrown", error.at);
          throw error;
        }
      }),
    allows: (fn, inputs) => start(() => allows(fn, inputs)),
    check: (theorem, inputs) =>
      start(() => {
        const values: Values = new Map(theorem.parameters.map((parameter, i) => [parameter.name, inputs[i]]));
        for (const step of theorem.steps) {
          if (step.kind === "given") {
            if (answer(step.condition, values) !== true) return "outside";
            continue;
          }
          let given: Value[];
          try {
            given = step.values.map((e) => evaluate(e, values, true));
          } catch (error) {
            if (error instanceof UnsafeRun) return "outside";
            throw error;
          }
          if (!allows(step.fn, given)) return "outside";
          try {
            const result = run(step.fn, given);
            values.set(step.result.name, step.caught ? false : result);
          } catch (error) {
            if (!(error instanceof Thrown)) throw error;
            if (!step.caught) return "fails";
            values.set(step.result.name, true);
          }
        }
        return answer(theorem.claim, values) === true ? "holds" : "fails";
      }),
  };
};

/** Whether `error` is a `throw` of the source that its function announces. */
export const isThrown = (error: unknown): boolean => error instanceof Thrown;
