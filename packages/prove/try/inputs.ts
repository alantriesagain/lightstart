/**
 * @file The inputs a quick test tries: every small one first, so that the
 * first one to break a rule is easy to read, then extreme and random ones.
 * The numbers and strings a function itself mentions are tried as well.
 */

import type { Fn, Type, Value, Variable } from "../form.ts";
import { INHERITED, alike } from "./evaluate.ts";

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

/** The numbers and strings written in a function, which are the ones most likely to matter to it. */
export interface Hints {
  numbers: bigint[];
  texts: string[];
}

/** Finds the hints of `fns`. */
export const hintsOf = (fns: Fn[]): Hints => {
  const numbers = new Set<bigint>();
  const texts = new Set<string>();
  const seen = new Set<object>();
  const visit = (part: unknown): void => {
    if (typeof part !== "object" || part === null || seen.has(part)) return;
    seen.add(part);
    if ("kind" in part && "value" in part) {
      if (part.kind === "int" && typeof part.value === "number") for (const by of [0, 1, -1]) if (Number.isSafeInteger(part.value + by)) numbers.add(BigInt(part.value + by));
      if (part.kind === "text" && typeof part.value === "string" && part.value.length < 40) texts.add(part.value);
    }
    if ("source" in part && "run" in part && typeof part.source === "string") for (const letter of part.source.replace(/\\/g, "")) texts.add(letter);
    Object.values(part).forEach(visit);
  };
  fns.forEach(visit);
  return { numbers: [...numbers].slice(0, 40), texts: [...texts].slice(0, 60) };
};

const LARGEST = Number.MAX_SAFE_INTEGER;
const LETTERS = ["", "a", "b", " ", "/", "\\", "\n", "\t", "\0", ".", "-", ":", "0", "9", "Z", "é", "\u007f", "\ud83d", "\ude00", "?", "#", "@", "_"];

/** Every combination of one value from each list, up to `most`, the small ones first. */
const combine = (lists: Value[][], most: number): Value[][] => {
  const total = lists.reduce((count, list) => count * list.length, 1);
  const made = Array.from({ length: Math.min(total, most * 4) }, (_, i) => {
    let rest = i;
    let size = 0;
    const picked = lists.map((list) => {
      const at = rest % list.length;
      rest = Math.floor(rest / list.length);
      size += at;
      return list[at];
    });
    return { picked, size };
  });
  return made.sort((a, b) => a.size - b.size).slice(0, most).map(({ picked }) => picked);
};

const distinct = (values: Value[]): Value[] => values.filter((value, i) => values.findIndex((own) => alike(own, value)) === i);

const objectOf = (type: Extract<Type, { kind: "record" }>, values: Value[]): Value => (type.tuple ? values : Object.fromEntries(type.fields.map((field, i) => [field.name, values[i]])));

const small = (type: Type, hints: Hints, depth: number): Value[] => {
  switch (type.kind) {
    case "int":
      if (type.range !== undefined) return distinct([0n, 1n, 2n, BigInt(type.range[1]), BigInt(type.range[0])]);
      return type.values?.map((value) => BigInt(value)) ?? distinct([0n, 1n, -1n, 2n, 3n, -2n, 7n, 10n, ...(depth < 2 ? hints.numbers : [])]);
    case "bool":
      return [false, true];
    case "text":
      return type.values ?? distinct(["", "a", "ab", " ", ...hints.texts.slice(0, depth < 2 ? 60 : 6), ...(depth < 1 ? ["/", "//", "a b", "\ud83d\ude00", "abc", "0", "constructor"] : [])]);
    case "maybe":
      return [...(type.undefined ? [undefined] : []), ...(type.null ? [null] : []), ...small(type.of, hints, depth)];
    case "any":
      return [undefined, null, false, true, 0n, 1n, "", "a", ...(type.whole === true ? [] : [0.5, Number.NaN]), ...hints.texts.slice(0, 6), []];
    case "list": {
      const items = small(type.item, hints, depth + 1).slice(0, 5);
      const at = (i: number): Value => items[i % items.length];
      return items.length === 0 ? [[]] : [[], ...items.map((item) => [item]), [at(1), at(2)], [at(2), at(1)], [at(0), at(0)], [at(0), at(1), at(2)]];
    }
    case "table": {
      const items = small(type.item, hints, depth + 1).slice(0, 3);
      return [new Map(), ...items.map((item) => new Map([["a", item]])), new Map([[hints.texts[0] ?? "b", items[0]]])];
    }
    case "record":
      return combine(
        type.fields.map((field) => small(field.type, hints, depth + 1).slice(0, depth === 0 ? 8 : 4)),
        depth === 0 ? 400 : 30,
      ).map((values) => objectOf(type, values));
    case "never":
      return [];
  }
};

/** Yields inputs for `parameters` without end; every run of the same seed gives the same ones. */
export function* inputsFor(parameters: Variable[], seed: number, hints: Hints): Generator<Value[]> {
  yield* combine(
    parameters.map((parameter) => small(parameter.type, hints, 0)),
    3000,
  );
  if (parameters.length === 0) return;

  const random = createRandom(seed);
  const below = (n: number): number => Math.floor(random() * n);
  const pick = <T>(values: readonly T[]): T => values[below(values.length)] as T;
  const int = (): bigint => {
    const kind = below(12);
    if (kind > 9 && hints.numbers.length > 0) return pick(hints.numbers);
    const size = kind < 4 ? below(12) : kind < 7 ? below(1000) : kind < 8 ? below(2 ** below(53)) : kind < 9 ? LARGEST - below(3) : Math.floor(random() * LARGEST);
    return BigInt(below(3) === 0 ? 0 - size : size);
  };
  const text = (): string => Array.from({ length: below(3) === 0 ? below(20) : below(5) }, () => (below(3) === 0 && hints.texts.length > 0 ? pick(hints.texts) : below(12) === 0 ? String.fromCharCode(below(65536)) : pick(LETTERS))).join("");
  const make = (type: Type, depth: number): Value => {
    switch (type.kind) {
      case "int":
        if (type.range !== undefined) return BigInt(below(2) === 0 ? below(4) : type.range[0] + below(type.range[1] - type.range[0] + 1));
        return type.values === null ? int() : BigInt(pick(type.values));
      case "bool":
        return below(2) === 0;
      case "text":
        return type.values === null ? text() : pick(type.values);
      case "maybe":
        if (below(3) > 0) return make(type.of, depth);
        return type.null && (!type.undefined || below(2) === 0) ? null : type.undefined ? undefined : make(type.of, depth);
      case "any":
        return pick<() => Value>([int, text, () => below(2) === 0, () => null, () => undefined, type.whole === true ? int : () => random() * 100, () => []])();
      case "list": {
        const length = below(3) === 0 ? below(depth === 0 ? 40 : 8) : below(6);
        const near = type.item.kind === "int" && type.item.values === null && type.item.range === undefined && below(2) === 0;
        return Array.from({ length }, () => (near ? BigInt(below(9) - 2) : make(type.item, depth + 1)));
      }
      case "table":
        return new Map(Array.from({ length: below(4) }, () => [below(8) === 0 ? pick(INHERITED.filter((key) => key !== "__proto__")) : text(), make(type.item, depth + 1)]));
      case "record":
        return objectOf(
          type,
          type.fields.map((field) => make(field.type, depth + 1)),
        );
      case "never":
        return undefined;
    }
  };
  while (true) yield parameters.map((parameter) => make(parameter.type, 0));
}

/** Writes a value as JavaScript does. */
export const show = (value: Value): string => {
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(show).join(", ")}]`;
  if (typeof value !== "object" || value === null) return String(value);
  const entries = value instanceof Map ? [...value] : Object.entries(value).filter(([, own]) => own !== undefined);
  return entries.length === 0 ? "{}" : `{ ${entries.map(([key, own]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${show(own)}`).join(", ")} }`;
};

/** A value as the source function takes it. */
export const toPlain = (value: Value): unknown => {
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries((value instanceof Map ? [...value] : Object.entries(value).filter(([, own]) => own !== undefined)).map(([key, own]) => [key, toPlain(own)]));
};
