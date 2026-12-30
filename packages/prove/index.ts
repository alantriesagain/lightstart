/**
 * @file What a source file and its proof file import. A proof file is ordinary
 * TypeScript: `light prove` reads its theorems, and nothing here runs in an
 * application.
 */

/**
 * A whole number JavaScript represents exactly: from -(2^53 - 1) to 2^53 - 1.
 * To TypeScript it is `number`; `light prove` proves that it stays in range.
 */
export type Int = number;

/**
 * A whole number from `Least` to `Most`, such as `Range<0, 4096>` for a width.
 * To TypeScript it is `number`; `light prove` proves that no other value is
 * given to it.
 */
export type Range<Least extends number, Most extends number> = Least | Most | number;

/** `a / b` rounded down, the whole-number division a proven function uses. */
export const idiv = (a: Int, b: Int): Int => Math.floor(a / b);

/** The smaller of two whole numbers. */
export const min = (a: Int, b: Int): Int => Math.min(a, b);

/** The larger of two whole numbers. */
export const max = (a: Int, b: Int): Int => Math.max(a, b);

/** The items of `list` added together, for use in a theorem or an invariant. */
export const sum = (list: readonly Int[]): Int => list.reduce((total, item) => total + item, 0);

/** Whether `a` and `b` hold the same values, at every depth; a field that is absent is the same as one that is undefined. */
export const same = (a: unknown, b: unknown): boolean => {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => same(left[key], right[key]));
};

/** The 16-bit units of `text`, as `charCodeAt` gives them. */
export const codes = (text: string): Int[] => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));

/** Whether calling `run` throws. */
export const throws = (run: () => unknown): boolean => {
  try {
    run();
    return false;
  } catch {
    return true;
  }
};

/** States that `claim` is true for every input the functions it calls allow. */
export function theorem<Values extends unknown[]>(name: string, claim: (...values: Values) => boolean): void {
  if (name === "" || typeof claim !== "function") throw new TypeError("theorem(name, claim) needs a name and a function");
}

/** Limits a theorem to the inputs for which `condition` is true. */
export function given(condition: boolean): asserts condition {
  if (!condition) throw new RangeError("this input is outside the theorem");
}

/**
 * States what is true before every turn of a loop in `of`, and after the last.
 * `loop` counts the function's loops from 1, and `claim` names the function's
 * own variables.
 */
export function invariant<Inputs extends unknown[], Locals extends unknown[]>(of: (...inputs: Inputs) => unknown, loop: number, claim: (...locals: Locals) => boolean): void {
  if (typeof of !== "function" || !(loop >= 1) || typeof claim !== "function") throw new TypeError("invariant(function, loop, claim) needs a function, a loop number from 1 and a function");
}

/** States what shrinks in every turn of a loop that does not count its turns, and is more than zero while it runs. */
export function decreases<Inputs extends unknown[], Locals extends unknown[]>(of: (...inputs: Inputs) => unknown, loop: number, value: (...locals: Locals) => Int): void {
  if (typeof of !== "function" || !(loop >= 1) || typeof value !== "function") throw new TypeError("decreases(function, loop, value) needs a function, a loop number from 1 and a function");
}
