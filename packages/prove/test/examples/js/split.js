/** @import { Int } from "@lightstart/prove" */

/**
 * Splits `total` between `people` without losing any.
 * @requires people > 0 && total >= 0
 * @param {Int} total
 * @param {Int} people
 * @returns {Int[]}
 */
export function split(total, people) {
  const base = Math.floor(total / people);
  const extra = total % people;
  /** @type {Int[]} */
  const out = [];
  for (let i = 0; i < people; i++) out.push(i < extra ? base + 1 : base);
  return out;
}
