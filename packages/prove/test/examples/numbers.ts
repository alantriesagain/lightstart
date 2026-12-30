import type { Int } from "@lightstart/prove";

/** @proven */
export const toLow = (a: Int): Int => a | 0;

/** @proven */
export const hash = (seed: Int, value: Int): Int => {
  let h = seed ^ value;
  h = Math.imul(h, 16777619);
  h ^= h >>> 13;
  h = (h << 5) + (h >> 2);
  return h & 0xffff;
};

/** @proven */
export const shifts = (a: Int, b: Int): Int[] => [a << b, a >> b, a >>> b, ~a, a & b, a | b];

/** @proven */
export const towardsZero = (a: Int, b: Int): Int => (b === 0 ? 0 : Math.trunc(a / b));

/** @proven */
export const roundedUp = (a: Int, b: Int): Int => (b === 0 ? 0 : Math.ceil(a / b));

/** @proven */
export const signs = (a: Int): Int => Math.sign(a) + Math.min(a, 5, -9) * 0 - Math.max(a, 3) + Math.abs(3);

/** @proven */
export const half = (low: Int, high: Int): Int => (low < 0 || high < low || high > 1000000 ? 0 : (low + high) >> 1);
