import type { Int } from "@lightstart/prove";

/**
 * Splits `total` between `people` without losing any.
 * @requires people > 0 && total >= 0
 */
export function split(total: Int, people: Int): Int[] {
  const base = Math.floor(total / people);
  const extra = total % people;
  const out: Int[] = [];
  for (let i = 0; i < people; i++) out.push(i < extra ? base + 1 : base);
  return out;
}
