import type { Int } from "@lightstart/prove";

/** @proven */
export const clamp = (value: Int, low: Int, high: Int): Int => Math.max(low, Math.min(value, high));

/** @proven */
export const isLeapYear = (year: Int): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** @proven */
export function pageCount(rows: Int, size: Int): Int {
  if (rows <= 0 || size <= 0) return 0;
  return Math.floor(rows / size) + (rows % size > 0 ? 1 : 0);
}

/** @proven */
export function wrap(index: Int, count: Int): Int {
  if (count <= 0) return 0;
  const rest = index % count;
  return rest < 0 ? rest + count : rest;
}

/** @proven */
export function largest(list: Int[], otherwise: Int): Int {
  if (list.length === 0) return otherwise;
  let best = list[0]!;
  for (const item of list) if (item > best) best = item;
  return best;
}

/** @proven */
export function countOver(list: readonly Int[], limit: Int): Int {
  let count = 0;
  for (const item of list) {
    if (item > limit) count++;
  }
  return count;
}

/** @proven */
export function indexOf(list: Int[], wanted: Int): Int {
  for (let i = 0; i < list.length; i++) {
    if (list[i] === wanted) return i;
  }
  return -1;
}

/** @proven */
export function reversed(list: Int[]): Int[] {
  const out: Int[] = [];
  for (let i = list.length - 1; i >= 0; i--) out.push(list[i]!);
  return out;
}

/** @proven */
export function inOrder(list: Int[]): boolean {
  for (let i = 1; i < list.length; i++) {
    if (list[i - 1]! > list[i]!) return false;
  }
  return true;
}

/** @proven */
export function largestLast(list: Int[]): Int[] {
  const out = [...list];
  for (let i = 1; i < out.length; i++) {
    const left = out[i - 1]!;
    const right = out[i]!;
    if (left > right) {
      out[i - 1] = right;
      out[i] = left;
    }
  }
  return out;
}
