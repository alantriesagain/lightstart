import type { Int } from "@lightstart/prove";

/** @proven */
export const digits = (n: Int): Int => {
  let left = n < 0 ? 0 - n : n;
  let count = 1;
  while (left > 9) {
    left = Math.floor(left / 10);
    if (count < 100) count++;
  }
  return count;
};

/** @proven */
export const gcd = (a: Int, b: Int): Int => {
  let x = a < 0 ? -a : a;
  let y = b < 0 ? -b : b;
  while (y !== 0) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x;
};

/** @proven */
export const evens = (list: Int[]): Int[] => {
  const out: Int[] = [];
  for (let i = 0; i < list.length; i += 2) out.push(list[i]!);
  return out;
};

/** @proven */
export const untilNegative = (list: Int[]): Int => {
  let count = 0;
  for (const item of list) {
    if (item < 0) break;
    if (item === 0) continue;
    count++;
  }
  return count;
};

/** @proven */
export const firstGap = (list: Int[]): Int => {
  let i = 0;
  while (i < list.length && list[i] === i) i++;
  return i;
};

/**
 * @throws {RangeError} for a side that is not positive
 * @proven
 */
export const area = (width: Int, height: Int): Int => {
  if (width <= 0 || height <= 0) throw new RangeError("a side must be positive");
  if (width > 1000 || height > 1000) throw new RangeError("a side is too long");
  return width * height;
};

/**
 * @throws when `area` does
 * @proven
 */
export const volume = (width: Int, height: Int): Int => area(width, height) % 10;

/** @proven */
export const outer = (rows: Int[][]): Int => {
  let found = 0;
  for (const row of rows) {
    for (const item of row) {
      if (item === 7) return 7;
      if (item > 100) break;
      found = item;
    }
  }
  return found;
};

/** @proven */
export const mixed = (n: Int): Int => {
  let i = 0;
  while (true) {
    if (i >= 20 || i === n) return i;
    i += 3;
  }
};
