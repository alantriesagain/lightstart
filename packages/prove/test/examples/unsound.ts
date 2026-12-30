import type { Int } from "@lightstart/prove";

/** @proven */
export function same(a: Int): Int {
  return a;
}

/** @requires list[0]! > 0 */
export function first(list: Int[]): Int {
  return list[0]!;
}
