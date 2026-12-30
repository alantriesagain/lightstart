import { type Int, theorem, invariant, min, sum } from "@lightstart/prove";
import { split } from "./split.js";

theorem("one part each", (total: Int, people: Int) => split(total, people).length === people);

theorem("adds up", (total: Int, people: Int) => sum(split(total, people)) === total);

theorem("nobody pays much more", (total: Int, people: Int) => split(total, people).every((part) => part <= Math.floor(total / people) + 1));

invariant(split, 1, (out: Int[], i: Int, base: Int, extra: Int) => out.length === i && sum(out) === i * base + min(i, extra) && out.every((part) => part <= base + 1));
