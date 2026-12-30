# @lightstart/prove

Proves small TypeScript and JavaScript functions. A test tries some inputs; a proof covers every one. [Lean](https://lean-lang.org), a program that checks mathematical proofs, confirms each proof, and there is no Lean to write.

Use it where one missed input is expensive: splitting money, page and index arithmetic, limits. It reads whole numbers, booleans and arrays of them so far. Strings, records, `null`, `while` and `throw` are refused with a message until they are supported.

## Prove that a function is safe

Mark the function with `@proven` and type its numbers as `Int`, which is `number` to TypeScript:

```ts
import type { Int } from "@lightstart/prove";

/** @proven */
export function largest(list: Int[], otherwise: Int): Int {
  if (list.length === 0) return otherwise;
  let best = list[0]!;
  for (const item of list) if (item > best) best = item;
  return best;
}
```

```console
$ light prove src/largest.ts
src/largest.ts
  proven        largest is safe
```

Safe means that, for every allowed input, the function never reads or writes outside an array, never divides by zero, never leaves the whole numbers JavaScript represents exactly (±(2^53 − 1)), and always ends. Without its first line, the same function is refused with the input that breaks it:

```console
  broken        largest
                  src/largest.ts:5: `list[0]` reads or writes outside the array for largest([], 0)
```

## Prove what a function means

`@requires` states what the inputs must satisfy. Theorems go in a proof file beside the source, `split.proof.ts` for `split.ts`:

```ts
import type { Int } from "@lightstart/prove";

/** @requires people > 0 && total >= 0 */
export function split(total: Int, people: Int): Int[] {
  const base = Math.floor(total / people);
  const extra = total % people;
  const out: Int[] = [];
  for (let i = 0; i < people; i++) out.push(i < extra ? base + 1 : base);
  return out;
}
```

```ts
import { type Int, theorem, invariant, min, sum } from "@lightstart/prove";
import { split } from "./split.ts";

theorem("one part each", (total: Int, people: Int) => split(total, people).length === people);

theorem("adds up", (total: Int, people: Int) => sum(split(total, people)) === total);

invariant(split, 1, (out: Int[], i: Int, base: Int, extra: Int) => out.length === i && sum(out) === i * base + min(i, extra));
```

| In a proof file | Means |
|---|---|
| `theorem(name, claim)` | The claim is true for every input the function allows. It includes the function's safety |
| `given(condition)` | Limits a theorem to the inputs that satisfy the condition, as a statement before `return` |
| `invariant(function, loop, claim)` | What is true before each turn of a loop and after the last; loops count from 1. The claim names the function's own variables |
| `sum`, `min`, `max`, `idiv` | Helpers for rules. `every`, `some` and `includes` work on arrays |

An `invariant` is there because a proof cannot run the loop: it needs a fact that holds for any number of turns. The tool finds the simple ones itself, such as how far a counter can move, so many loops need none.

A proof file is never imported by the application, so it is never shipped. Numbers in a rule have no size limit.

## The command

| Command | Does |
|---|---|
| `light prove [paths...]` | Tries inputs, then has Lean check a proof of each marked function and theorem. It exits with 1 unless all are proven |
| `light prove --test` | Only tries inputs, without Lean. Nothing is proven |

A proof needs Lean 4.37.1 ([install](https://lean-lang.org/install)), found on `PATH`, in `~/.elan/bin` or at `LIGHT_LEAN`. The compiled library is kept in `~/.cache/lightstart/prove`, or in `LIGHT_PROVE_CACHE`.

| Result | Means |
|---|---|
| proven | Lean accepted a proof for every allowed input |
| broken | An input breaks it, and the report shows it |
| not proven | No input tried breaks it and Lean found no proof. The code may be right: add an `invariant` or a `@requires` |
| not supported | The report names the part the tool does not read. Nothing is skipped in silence |

## What a proof does not cover

- **The rules themselves.** A theorem can be true and still say too little. A redirect check that always answers `/` never leaves the site.
- **The step from TypeScript to Lean.** The proof is about a Lean copy of the function. The package's tests run each example on 10,000 inputs in Lean and in node and require the same answers, and `light prove` compares its reading of a function with the real one.
- **Callers that are not proven.** They can still pass a decimal, or an input `@requires` rules out.
- **Memory.** An array longer than JavaScript allows, or a full stack, stops a proven function too.
- **The code around it.** Pages, databases and requests that arrive together still need tests.
