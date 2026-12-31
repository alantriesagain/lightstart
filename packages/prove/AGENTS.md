# Working on @lightstart/prove

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep, why it is built this way, what else exists, and what was measured. The research and the numbers are from December 2026; check a version or a claim about another project again before relying on it.

## Layout

| Where | What |
|---|---|
| `index.ts` | What a source or a proof file imports: `Int`, `Range`, `idiv`, `theorem`, `given`, `invariant` and the rest. They run as ordinary code |
| `form.ts` | The internal form a function is read into. Everything after `read/` works on it and never sees TypeScript |
| `read/` | TypeScript or JavaScript into the internal form, with the compiler's own API. Refuses, with a message, what it does not know |
| `try/` | Runs the internal form on many inputs, looks for one that breaks it, guesses facts about loops, and compares the reading with the real function and with a scriptc binary |
| `lean/Prove.lean` | The library every proof uses: what JavaScript's operations mean, the facts about them, and the tactics |
| `lean/write.ts`, `rule.ts`, `types.ts` | The internal form into Lean definitions and statements |
| `lean/run.ts` | Finds Lean, compiles the library once, checks a generated file and its axioms |
| `prove.ts` | One file from start to end: read, try, write, check |
| `record.ts`, `report.ts` | `proofs.json`, and what the terminal says |
| `cli/commands/prove.ts` | `light prove`, the only file that imports from Light |
| `test/examples/` | Functions that hold, and next to them the ones that must fail: `broken.ts`, `unsound.ts`, `hidden.ts` |

## Rules the sources keep

- **Lean is the only judge.** A function is "proven" when Lean accepts the statement this package wrote, with no gap, on the axioms `propext`, `Classical.choice` and `Quot.sound`. A guess, a tried input or a tactic never makes it so.
- **The tool writes the statement.** Nothing a source or a proof file says goes into Lean as Lean text.
- **What is not known is refused, by name.** A wrong reading proves something about another function, which is worse than no proof. That includes a file that defines a `Math` of its own.
- **Each new piece of the language comes with three things:** an example `test/compare.test.ts` runs in Lean and in Node, a broken twin that must not be proven, and a refusal test for the forms left out.
- **Generated names carry a mark no source name can have**, so a variable of the source never hides one of them.
- **A fact about JavaScript belongs in `Prove.lean`, proven there**, not as a hint in somebody's source.
- **Nothing outside the command imports from Light**, only Node and TypeScript. `test/alone.test.ts` holds it.
- **One Lean version**, `LEAN_VERSION`. The tactics build on parts of Lean that still change between versions, so raising it means proving everything again.

## Why it is built this way

| Choice | Why | Instead of |
|---|---|---|
| Lean | A small kernel checks every proof, so a bug in the search for one cannot give a false "proven", and what the search does not find a person could finish by hand | Dafny or Z3: more is found with no help, but the whole solver has to be trusted. A checker of our own: years of work. Only trying inputs: no certainty, though it finds most bugs |
| Our own tool | It has to change with what Light needs. Others are references | Building on one of the projects below |
| Safety from one tag, meaning from theorems | `@proven` alone already gives something: no index out of bounds, no inexact number, no division by zero, an end to each loop. Theorems are for the few functions where meaning matters | Asking for a specification first |
| `name.proof.ts`, in TypeScript | Editors, Node and the type checker read it as it is, and the source stays clean | A `.lts` file, which TypeScript, Node and editors do not open. Lean text beside the source. `//@` comments, which nothing checks |
| Whole numbers only | Lean's `Float` is opaque to its kernel, so a fact about decimals needs axioms of our own (Thales assumes twelve). `Int` with a check at 2^53 is exact | Decimals. A mathematical whole number with no check at 2^53 |
| TypeScript's compiler API | It answers with types and works on any project | scriptc's internal form: about 179 kinds of node, made for generating code, and free to change |
| Strings as 16-bit units | It is what `length`, `slice` and `charCodeAt` count | Lean's `String`, which counts characters |
| Types are not trusted for facts | What narrows a type is read as a condition and proven again | Believing TypeScript, which is wrong for an index, a cast and `x.constructor` |
| Loop facts are guessed from runs | Most loops need the same few facts. A wrong guess is dropped, since Lean has to prove it as well | Asking for an `invariant` at every loop |
| `grind`, Lean's own, and no Mathlib | One download, and a library that compiles in seconds | Mathlib, several gigabytes |
| `proofs.json` | Only whoever makes a new proof needs Lean. CI and everybody else check a hash | Lean on every machine |
| No model and no account | The same input gives the same answer | A tool that asks an AI for proofs. An agent can still write theorems and invariants; Lean judges them alike |

What still has to be trusted is the step from TypeScript to Lean. `test/compare.test.ts` covers it by running both on the same inputs, and `light prove` compares its reading of each function with the real one.

scriptc fits beside it: scriptc makes the types hold in the running program and a proof makes the logic hold, so a proven source, compiled with scriptc and compared with `--binary`, is the strongest form there is here.

## What else exists

| Project | What it does | What to know |
|---|---|---|
| [TScert](https://github.com/cristianoc/TScert), Cristiano Calcagno ([paper](https://arxiv.org/abs/2612.39996)) | Checks TypeScript with range and comparison rules in annotations, and the checker itself is proven sound in 315,000 lines of Lean | Covers its own front end (48,094 lines, with 502 notes about effects) and all of Pretext (9,804 lines), where it found two reads out of bounds. An endless loop or a `throw` is allowed, and rules say less than a theorem can. Its licence is MIT with AI use excluded: read the paper, **never copy or feed its code** |
| [LemmaScript](https://github.com/midspiral/LemmaScript), Midspiral | `//@` comments in TypeScript become Dafny, or Lean with Velvet | About 40 case studies in its `CASE_STUDIES.md`, with bugs reported in opencode and Rallly. Numbers are mathematical; going past 2^53 is outside its proofs (`DESIGN_NUMBERS.md`). A person finishes `.proof.lean` files |
| [Thales](https://github.com/jessealama/thales), Jesse Alama | Compiles a strict subset of TypeScript to Lean | MIT. No classes, mutation or `async`. Numbers are `Float`, with twelve axioms its `docs/axioms.md` lists |
| [formver-ts](https://github.com/n3m6/formver-ts) | Checks TypeScript with Z3, and at run time where it cannot | |
| [lean2ts](https://github.com/O6lvl4/lean2ts) | The other direction: types from Lean to TypeScript | |
| [Velvet](https://ilyasergey.net/assets/pdf/papers/velvet-cav26.pdf) | Dafny's style of program proofs inside Lean | 21 of its 27 programs needed no proof by hand, and Dafny needed help on the same six. It is the best evidence that Lean's automation is enough for small functions |
| [SPARK's Silver level](https://docs.adacore.com/spark2014-docs/html/ug/en/source/silver_level.html) | "No error at run time" as a level of its own for Ada, used in industry for years | The model for one tag that means safety. It too often needs preconditions and loop invariants, and is weak at products and division |
| Cedar, Amazon's permission language | A Lean model and the shipped Rust are run on the same random inputs | The idea behind `test/compare.test.ts` and `--binary`. From memory: no source was checked |

About Lean itself: the [tutorial on `vcgen`](https://lean-lang.org/doc/tutorials/latest/vcgen/) is the closest to what `js_step` does. The [trademark policy](https://lean-lang.org/trademark-policy) lets a package say it works with Lean as long as it does not look official, but a product name that contains "Lean", such as "LeanTypeScript", needs written permission. Microsoft's rules for the name "TypeScript" were not checked.

### What AI can do with proofs

- [Vericoding, 2025](https://arxiv.org/pdf/2509.22908v1): models wrote verified code from a given specification for 82% of the Dafny tasks, 44% in Verus and 27% in Lean. The task sets differ, so this does not rank the languages.
- [VERINA](https://arxiv.org/html/2505.23135v2), 189 tasks in Lean: 3.6% of the proofs when it came out. [CLEVER](https://arxiv.org/html/2505.13938v4), 161 tasks: one solved from start to end.
- [VeriBench, 2026](https://cs.stanford.edu/people/brando9/professional_documents/papers/NeurIPS_2026_VeriBench.pdf): agents that see the compiler's answers are reported to solve nearly all of CLEVER (it cites this from others), but the best agent's own theorems matched the intended ones at 0.156 of 1 or less.

Finding proofs improves fast; deciding what is worth proving does not. So a person reads the theorems, and they have to be short enough to read.

## What was measured

| What | Result |
|---|---|
| Lean | 630 MB to download, 3.4 GB on disk |
| Functions of Light the tool can read | 478 of about 4,070 (12%); 432 of them proven safe with nothing added |
| `--survey` of all of Light | 28 s |
| Checking the recorded proofs again | About 3 s |
| 90 bugs put into three files on purpose | Tests found 70, proofs 75, both together 85. Trying inputs alone found 73 |
| The same for the table's paging alone, 30 bugs | Tests 26, proofs 19: the theorems said too little |
| Bugs found in Light | A built file named like an inherited property, such as `x.constructor`, got a wrong content type, and a table with pages of size 0 went wrong |
| A strategy game whose decisions were all moved to a `rules/` folder of 21 files | 233 of its 245 functions could be read (95%, against 12% of Light). With nothing added, and its numbers taken to be within a million, 193 were proven safe (79%). 21 need a limit that rules out a zero or a huge number, 19 more were not proven, 12 were refused: decimals, `sort`, `reduce`, `flatMap`, recursion and a function as a value. The survey took 2 s |
| Real bugs in that game | One, from a complaint of the tool: a village's trust was reckoned from a total and a count that did not agree |
| 42 of its rules as a native binary | The same 4,380 answers as Node |

What follows from them:

- Most bugs are found by trying inputs; Lean adds certainty. `--survey` and `--test` are useful with no Lean at all.
- Proofs and tests find different bugs. Neither replaces the other.
- Where the code is written matters more than how much the tool reads. A `rules/` folder of functions that take values and answer values goes from 12% readable to 95%, and is easier to test even if nothing is ever proven.

**Whether it is worth keeping** is open. It is for a small set of functions where a mistake is expensive: permissions, redirects, paging, money. Judge it by whether reading the theorems makes a review easier, not by bugs found. If by March 2027 it does not, drop Lean and keep the survey. A test nobody ran yet: six changes, half reviewed from the code and half from the theorems and the result.

## What building it taught

- Division, remainder and `min` each needed facts in the library. Hints in the source were never enough and did not carry over.
- An operation needs a name of its own in Lean (`quot`, `left`). Lean's simplifier rewrites its own `fdiv` and `tmod` into forms the facts no longer match.
- Facts about negative division have to be limited, or the search never ends.
- One slow proof must not fail a file: each gets its own limit, and a file that runs out is tried again proof by proof.
- False alarms end a survey. `slice(start, undefined)` and 0.5 passed as a whole number were the first two.
- A large constant table is proven once and then used by name.
- A theorem's title is not checked, so it can promise more than the theorem says. A review reads the body.

## Known gaps

- Nothing warns when `proofs.json` is older than the source it is for.
- Nothing says what the theorems leave open, so a thin rule looks as good as a full one.
- A proof is about one function and the ones it calls. It does not see two requests that interleave, such as a count read and then written.
- Functions the reader refuses are in the README.

## What could come next

`Map` and `Set`; state machines; encoding and decoding that give back the same value; simple classes; decimals last. Beside the language: a report of what the theorems leave open, instructions for an agent on finishing a proof, and a `name.proof.lean` for a proof by hand.
