# @lightstart/prove

Proves small TypeScript and JavaScript functions. A test tries some inputs; a proof covers every one. [Lean](https://lean-lang.org), a program that checks mathematical proofs, confirms each proof, and there is no Lean to write.

Use it where one missed input is expensive: who may read a row, where a redirect may go, splitting money, page and index arithmetic. Most code does not need it, and code that reads files, draws a page or waits for a request cannot be proven.

## Prove that a function is safe

Mark the function with `@proven` and type its whole numbers as `Int`, which is `number` to TypeScript:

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

1 proven
```

Safe means that, for every allowed input, the function:

- never reads or writes outside an array or a string;
- never uses a value that is `null`, `undefined` or of another type than a cast or `!` says;
- never reads what every object inherits, as `TYPES["constructor"]` does;
- never divides by zero, and never leaves the whole numbers JavaScript represents exactly (±(2^53 − 1));
- never throws, unless it is marked `@throws`;
- always ends, and returns what its type says.

Without its first line, the same function is refused with the input that breaks it:

```console
  broken        largest
                  src/largest.ts:5: `list[0]` reads or writes outside the array or string for largest([], 0)
```

The same goes for this one, which answers with a function where its type promises a string:

```ts
const TYPES: Record<string, string> = { css: "text/css", html: "text/html", js: "text/javascript" };

/** @proven */
export const typeOf = (extension: string): string => TYPES[extension] ?? "application/octet-stream";
```

```console
  broken        typeOf
                  src/types.ts:4: `TYPES[extension]` reads what every object inherits for typeOf("constructor")
```

`Range<0, 10000>` is an `Int` with a least and a most. Two of any size can multiply to more than JavaScript represents, and two sides of up to 10,000 cannot:

```ts
import type { Int, Range } from "@lightstart/prove";

/** @proven */
export const area = (width: Range<0, 10000>, height: Range<0, 10000>): Int => width * height;
```

JavaScript is read by its JSDoc types, with `/** @import { Int } from "@lightstart/prove" */`.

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
| `decreases(function, loop, value)` | What shrinks each turn of a `while` loop, when the tool does not find it |
| `same(a, b)` | Whether two objects or arrays are equal at every depth |
| `throws(() => call)` | Whether a call throws |
| `sum`, `min`, `max`, `idiv`, `codes` | Helpers for rules. `every`, `some` and `includes` work on arrays |

An `invariant` is there because a proof cannot run the loop: it needs a fact that holds for any number of turns. The tool guesses facts from runs of the function and keeps those Lean proves, so most loops need none.

A proof file is never imported by the application, so it is never shipped. Numbers in a rule have no size limit.

## Keep rules in a folder of their own

What stops a function from being proven is often not its logic but what is mixed with it: a request, the page, the time. In a project on light, a `rules/` folder at the top of a package, or in its `src/`, holds logic that only takes values and answers values, and `light check` keeps everything else out of it:

```
rules/
  permissions.ts         what the application imports
  permissions.proof.ts   what it promises
```

The rest of the application reads the clock or the database and passes in the values. A folder that passes the check is not proven, and may hold functions `light prove` cannot read: `light prove` tells which ones are.

## The command

| Command | Does |
|---|---|
| `light prove [paths...]` | Tries inputs, then has Lean check a proof of each marked function and theorem. It exits with 1 unless all are proven |
| `light prove --test` | Only tries inputs, without Lean. Nothing is proven |
| `light prove --survey` | Tries inputs on every function it can read, marked or not, and lists the ones an input breaks. It never runs the file itself, so it can go over a whole project |
| `light prove --binary` | Also compiles the functions with the project's [scriptc](https://scriptc.dev) and compares what the native binary answers with what Node answers |
| `light prove --fresh` | Proves everything again, without `proofs.json` |

A search of a folder leaves out `test`, `tests` and `fixtures`.

What Lean proved is kept in `proofs.json` beside the package's `package.json`, with a hash of all each proof depends on. Commit it: while the hash is the same Lean is not asked again, and a machine without Lean, such as a CI runner, still tells which functions are proven. It is a record and not a proof, and an edit by hand is believed, so run `--fresh` where that matters.

A new proof needs Lean 4.37.1 ([install](https://lean-lang.org/install)), found on `PATH`, in `~/.elan/bin` or at `LIGHT_LEAN`. The compiled library is kept in `~/.cache/lightstart/prove`, or in `LIGHT_PROVE_CACHE`.

| Result | Means |
|---|---|
| proven | Lean accepted a proof for every allowed input |
| broken | An input breaks it, and the report shows it. With `--binary`, also a binary that answers otherwise than Node |
| not proven | No input tried breaks it and Lean found no proof. The code may be right: add an `invariant`, a `Range` or a `@requires` |
| not supported | The report names the part the tool does not read. Nothing is skipped in silence |

## What it reads

Whole numbers, booleans, strings, arrays, typed arrays, objects, tables such as `Record<string, T>`, missing values, `unknown`, type parameters, `for`, `for…of` over arrays, `while`, `switch`, `throw`, and the common methods of strings and arrays.

It refuses, with a message, decimals, `async`, recursion, closures, `new`, unions of objects, `sort`, `reduce`, `Map` and `Set`, and a function that changes an object or array it was given.

## What a proof does not cover

- **The rules themselves.** A theorem can be true and still say too little. A redirect check that always answers `/` never leaves the site. Tests with real cases are still needed beside a proof.
- **The step from TypeScript to Lean.** The proof is about a Lean copy of the function. The package's tests run each example on up to 3,000 inputs in Lean and in Node and require the same answers, and `light prove` compares its reading of a function with the real one.
- **Negative zero.** `-0` is read as `0`.
- **Callers that are not proven.** They can still pass a decimal, or an input `@requires` rules out. Another function is assumed not to change an object while it is read.
- **Memory.** An array longer than JavaScript allows, or a full stack, stops a proven function too.
- **The binary.** `--binary` compares up to 150 inputs for each function. That is a test, not a proof.

## Why Lean, and what else there is

[Lean](https://lean-lang.org) checks each proof with a small kernel, so a mistake in how this package looks for a proof cannot make a wrong function "proven".

Other tools prove things about TypeScript: [TScert](https://github.com/cristianoc/TScert) checks ranges and comparisons over whole code bases with a checker that is itself proven, [LemmaScript](https://github.com/midspiral/LemmaScript) turns comments into Dafny or Lean, and [Thales](https://github.com/jessealama/thales) compiles a strict subset to Lean. This one is for a few functions of a project where a mistake is expensive, with rules written like tests. [AGENTS.md](AGENTS.md) has the comparison with sources, the reasons for each choice and what was measured.
