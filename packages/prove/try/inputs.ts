/**
 * @file The inputs a quick test tries: every small one first, so that the
 * first one to break a rule is easy to read, then extreme and random ones.
 */

import type { Type, Variable } from "../form.ts";
import type { Value } from "./evaluate.ts";

/** A repeatable source of numbers from 0 to 1. */
export const createRandom = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const LARGEST = Number.MAX_SAFE_INTEGER;

const SMALL: Record<Type, Value[]> = {
  int: [0n, 1n, -1n, 2n, 3n, -2n, 7n, 10n],
  bool: [false, true],
  ints: [[], [0n], [1n], [-1n], [1n, 2n], [2n, 1n], [3n, 3n], [1n, 2n, 3n]],
  bools: [[], [false], [true], [true, false]],
};

/** Yields inputs for `parameters` without end; every run of the same seed gives the same ones. */
export function* inputsFor(parameters: Variable[], seed: number): Generator<Value[]> {
  const total = parameters.reduce((count, parameter) => count * SMALL[parameter.type].length, 1);
  const order = Array.from({ length: Math.min(total, 4096) }, (_, i) => {
    let rest = i;
    let size = 0;
    const picked = parameters.map((parameter) => {
      const choices = SMALL[parameter.type];
      const at = rest % choices.length;
      rest = Math.floor(rest / choices.length);
      size += at;
      return choices[at];
    });
    return { picked, size };
  }).sort((a, b) => a.size - b.size);
  for (const { picked } of order) yield picked;
  if (parameters.length === 0) return;

  const random = createRandom(seed);
  const below = (n: number): number => Math.floor(random() * n);
  const int = (): bigint => {
    const kind = below(10);
    const size = kind < 4 ? below(12) : kind < 7 ? below(1000) : kind < 8 ? below(2 ** below(53)) : kind < 9 ? LARGEST - below(3) : Math.floor(random() * LARGEST);
    return BigInt(below(3) === 0 ? 0 - size : size);
  };
  const make = (type: Type): Value => {
    if (type === "int") return int();
    if (type === "bool") return below(2) === 0;
    const length = below(3) === 0 ? below(40) : below(6);
    if (type === "bools") return Array.from({ length }, () => below(2) === 0);
    const near = below(2) === 0;
    return Array.from({ length }, () => (near ? BigInt(below(9) - 2) : int()));
  };
  while (true) yield parameters.map((parameter) => make(parameter.type));
}

/** Writes a value as JavaScript does. */
export const show = (value: Value): string => (Array.isArray(value) ? `[${value.map((item: Value) => show(item)).join(", ")}]` : String(value));

/** A value as the source function takes it. */
export const toPlain = (value: Value): unknown => (typeof value === "bigint" ? Number(value) : Array.isArray(value) ? value.map((item: Value) => toPlain(item)) : value);
