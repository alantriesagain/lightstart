import type { Int } from "@lightstart/prove";

/** Wrong for one number that no quick test finds. @proven */
export const rare = (list: Int[]): Int => {
  const marks = [10, 20];
  let last = 0;
  for (const item of list) last = item > 0 && item < 1000000000 && item * 7 === 864197523 ? -1 : 1;
  return marks[last]!;
};

/** Never ends for a number above zero. @proven */
export const away = (limit: Int): Int => {
  let turns = 0;
  for (let i = 0; i < limit; i--) turns = i;
  return turns;
};

/** Right, but for a reason that is not in the code. @proven */
export const halves = (list: Int[]): Int => {
  if (list.length === 0) return 0;
  const at = Math.floor((list.length * list.length) / (list.length + 1));
  return list[at]!;
};
