import { idiv, max, min } from "@lightstart/prove";
import type { Int, Range } from "@lightstart/prove";

/** Names Lean uses for itself, and one name declared twice. @proven */
export function names(k: Int, s: Int, end: Int[]): Int {
  let r = 0;
  const fun = k > s;
  for (let at = 0; at < end.length; at++) {
    const r_2 = end[at]!;
    if (fun) {
      const r = r_2 > 0;
      if (r) return at;
    }
  }
  r = fun ? 1 : 2;
  return r;
}

/** Nested loops, with a counter in each. @proven */
export function pairs(list: Int[]): Int {
  let found = 0;
  for (let i = 0; i < list.length; i++) {
    let here = 0;
    for (let j = i + 1; j < list.length; j++) if (list[i] === list[j]) here = 1;
    found += here > 0 ? 1 : 0;
  }
  return found;
}

/** Several variables, changed on some paths only. @proven */
export function spread(list: Int[], start: Int): Int[] {
  let low = start;
  let high = start;
  let seen = false;
  for (const item of list) {
    if (!seen || item < low) low = item;
    if (!seen || item > high) {
      high = item;
    } else if (item === high) {
      seen = true;
    }
    seen = true;
  }
  return seen ? [low, high] : [];
}

/** Division and remainder of negative numbers. @proven */
export function divide(a: Int, b: Int): Int[] {
  if (b === 0) return [0, 0, 0];
  if (b === -1) return [max(a, -a), min(a, -a), Math.abs(a)];
  return [idiv(a, b), Math.floor(a / b), a % b];
}

/** Booleans as values, in arrays and compared. @proven */
export function flags(list: Int[], wanted: boolean): boolean[] {
  const out: boolean[] = [];
  for (let i = list.length; i > 0; i--) {
    const even = list[i - 1]! % 2 === 0;
    out.push(even === wanted);
    if (even !== wanted && out.length > 3) return out;
  }
  return out;
}

/** The right of `&&` runs only when the left holds. @proven */
export function guarded(list: Int[], i: Int): Int {
  if (i >= 0 && i < list.length && list[i]! > 0) return list[i]!;
  return i < 0 || i >= list.length || list[i] === 0 ? 0 : -1;
}

/** `<=` and a start that is not zero. @proven */
export function between(from: Int, to: Int): Int {
  if (from < -1000 || to > 1000) return 0;
  let count = 0;
  for (let i = from; i <= to; i++) count++;
  return count;
}

/** Unsafe for many inputs, so that Lean and the quick test must agree on where. @requires list.length < 50 */
export function careless(list: Int[], i: Int, by: Int): Int {
  const copy = [...list];
  copy[i] = list[i]! * by;
  let total = 0;
  for (const item of copy) total += item;
  return idiv(total, by) - i;
}

/** @proven */
export const page = <T>(rows: T[], from: Range<0, 1000000>, size: Range<1, 1000>): T[] => rows.slice(from, from + size);

/** @proven */
export const lastOf = <T>(items: readonly T[]): T | undefined => items[items.length - 1];

/** @proven */
export const oldest = <P extends { age: Int }>(people: P[]): Int => {
  let most = 0;
  for (const { age } of people) if (age > most) most = age;
  return most;
};

/** Names the generated Lean uses for itself. @proven */
export const within = (min: Range<0, 100>, max: Range<0, 100>, t: { from: Range<0, 100> }): Int => {
  const size = Math.max(min, Math.min(max, 2 * t.from + 1));
  return size + 3 * t.from + max;
};
