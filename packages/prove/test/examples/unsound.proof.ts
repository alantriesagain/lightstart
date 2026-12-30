import { type Int, given, theorem } from "@lightstart/prove";
import { first, same } from "./unsound.ts";

theorem("false for one number", (a: Int) => same(a) !== 123456789);
theorem("false at the edge", (a: Int) => same(a) < 9007199254740991);
theorem("a condition with no value does not hide an input", (list: Int[], a: Int) => {
  given(!(list[0]! > 5));
  return same(a) === a && list.length > 0;
});
theorem("never applies", (list: Int[]) => {
  given(list.length > 2 && list.length < 2);
  return first(list) === 7;
});
