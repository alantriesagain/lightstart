/**
 * @file Guesses facts about loops by watching them run: which counters stay
 * above zero, below a length or beside each other. A guess is never trusted.
 * It goes into the proof as something Lean must prove as well, and one that
 * Lean cannot prove is dropped.
 */

import { INT } from "../form.ts";
import type { Expression, Fn, Loop, Value, Variable } from "../form.ts";
import { createEvaluator } from "./evaluate.ts";
import { hintsOf, inputsFor } from "./inputs.ts";

/** A number to watch: a variable, a length, or a small constant. */
interface Watched {
  expression: Expression;
  moves: boolean;
  read: (values: Map<string, Value>) => bigint | null;
}

interface Gap {
  least: bigint;
  most: bigint;
}

const TRIES = 1500;
const STEPS = 400000;
const ENOUGH = 20;

const variable = (own: Variable): Expression => ({ kind: "variable", name: own.name, type: own.type });
const number = (value: number): Expression => ({ kind: "int", value });

const watchedOf = (loop: Loop): Watched[] => {
  const counter = loop.over.kind === "while" ? null : loop.over.variable;
  const names = new Map([...loop.scope.values(), ...loop.state].map((own) => [own.name, own]));
  const moving = new Set(loop.state.map((own) => own.name));
  const found: Watched[] = [];
  for (const own of names.values()) {
    const moves = moving.has(own.name);
    if (own.type.kind === "int") {
      found.push({
        expression: variable(own),
        moves,
        read: (values) => {
          const value = values.get(own.name);
          return typeof value === "bigint" ? value : null;
        },
      });
    } else if (own.type.kind === "list" || own.type.kind === "text") {
      found.push({
        expression: { kind: "length", of: variable(own) },
        moves,
        read: (values) => {
          const value = values.get(own.name);
          return Array.isArray(value) || typeof value === "string" ? BigInt(value.length) : null;
        },
      });
    }
  }
  for (const value of [0, 1, -1]) found.push({ expression: number(value), moves: false, read: () => BigInt(value) });
  return counter === null || names.has(counter.name) ? found : [...found, { expression: variable(counter), moves: false, read: (values) => values.get(counter.name) as bigint | null }];
};

const maybesOf = (loop: Loop): Variable[] => loop.state.filter((own) => own.type.kind === "maybe");

const listsOf = (loop: Loop): Variable[] => loop.state.filter((own) => own.type.kind === "list" && own.type.item.kind === "int");

/** Guesses facts for the loops of `fn` and of every function it calls, by loop. */
export const guessFacts = (fn: Fn, loops: Loop[]): Map<Loop, Expression[]> => {
  const watched = new Map(loops.map((loop) => [loop, watchedOf(loop)]));
  const gaps = new Map(loops.map((loop) => [loop, new Map<string, Gap>()]));
  const items = new Map(loops.map((loop) => [loop, new Map<string, bigint>()]));
  const absent = new Map(loops.map((loop) => [loop, new Set<string>()]));
  const seen = new Map(loops.map((loop) => [loop, 0]));
  const evaluator = createEvaluator((loop, values) => {
    const own = watched.get(loop);
    const pairs = gaps.get(loop);
    if (own === undefined || pairs === undefined) return;
    seen.set(loop, (seen.get(loop) ?? 0) + 1);
    const numbers = own.map((part) => part.read(values));
    own.forEach((a, i) => {
      const left = numbers[i];
      if (!a.moves || left === null || left === undefined) return;
      own.forEach((b, j) => {
        const right = numbers[j];
        if (i === j || right === null || right === undefined || (b.moves && j < i)) return;
        const key = `${String(i)} ${String(j)}`;
        const by = left - right;
        const gap = pairs.get(key);
        if (gap === undefined) pairs.set(key, { least: by, most: by });
        else {
          if (by < gap.least) gap.least = by;
          if (by > gap.most) gap.most = by;
        }
      });
    });
    for (const { name } of maybesOf(loop)) if ((values.get(name) ?? null) === null) absent.get(loop)?.add(name);
    for (const list of listsOf(loop)) {
      const least = items.get(loop);
      const value = values.get(list.name);
      if (Array.isArray(value)) for (const item of value) if (typeof item === "bigint" && item < (least?.get(list.name) ?? 2n ** 60n)) least?.set(list.name, item);
    }
  });
  let tries = 0;
  for (const inputs of inputsFor(fn.parameters.map((parameter, i) => ({ ...parameter, type: fn.assumed?.[i] ?? parameter.type })), 3, hintsOf([fn]))) {
    if (++tries > TRIES || evaluator.spent() > STEPS) break;
    try {
      if (evaluator.allows(fn, inputs)) evaluator.run(fn, inputs);
    } catch {
      continue;
    }
  }
  return new Map(
    loops.map((loop) => {
      const own = watched.get(loop) ?? [];
      const facts: Expression[] = [];
      if ((seen.get(loop) ?? 0) < ENOUGH) return [loop, facts];
      for (const [key, { least, most }] of gaps.get(loop) ?? []) {
        const [i, j] = key.split(" ").map(Number);
        const left = own[i ?? 0]?.expression;
        const right = own[j ?? 0]?.expression;
        if (left === undefined || right === undefined) continue;
        if (least === 0n && most === 0n) facts.push({ kind: "compare", operator: "===", left, right });
        else if (least === 0n || least === 1n) facts.push({ kind: "compare", operator: least === 0n ? ">=" : ">", left, right });
        else if (most === 0n || most === -1n) facts.push({ kind: "compare", operator: most === 0n ? "<=" : "<", left, right });
      }
      for (const [name, least] of items.get(loop) ?? []) {
        const list = loop.state.find((part) => part.name === name);
        if (list === undefined || least < 0n) continue;
        const item: Variable = { name: "«item»", source: "item", type: INT };
        facts.push({ kind: "every", at: loop.at, of: variable(list), item, body: { kind: "compare", operator: ">=", left: variable(item), right: number(0) } });
      }
      for (const own of maybesOf(loop)) if (absent.get(loop)?.has(own.name) !== true) facts.push({ kind: "not", value: { kind: "missing", value: variable(own), which: "either" } });
      return [loop, facts];
    }),
  );
};
