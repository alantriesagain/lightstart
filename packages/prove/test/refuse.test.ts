// node-only
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { proveTexts } from "./_helpers.ts";

const HEAD = 'import type { Int } from "@lightstart/prove";\n';

/** A function body the tool must refuse, and words its reason must hold. */
const CASES: Array<[string, string, string]> = [
  ["a decimal", "(a: Int): Int { return a / 2; }", "can give a decimal"],
  ["a plain number", "(a: number): Int { return 1; }", "use `Int`"],
  ["any", "(a: any): Int { return 1; }", "type `any`"],
  ["loose equality", "(a: Int): boolean { return a == 1; }", "`===`"],
  ["var", "(a: Int): Int { var b = a; return b; }", "`var`"],
  ["a random number", "(a: Int): Int { return Math.random(); }", "not supported"],
  ["a call to another function", "(a: Int): Int { return other(a); }", "calling `other`"],
  ["a variable from outside", "(a: Int): Int { return a - offset; }", "`offset` is not a variable"],
  ["no value on one path", "(a: Int): Int { if (a > 0) return 1; }", "without returning"],
  ["a change to the caller's array", "(a: Int[]): Int[] { a.push(1); return a; }", "belongs to the caller"],
  ["a change to the caller's item", "(a: Int[]): Int[] { a[0] = 1; return a; }", "belongs to the caller"],
  ["a caller's array under another name", "(a: Int[]): Int[] { const b = a; b.push(1); return b; }", "must start as a new one"],
  ["a new name taken later", "(a: Int[]): Int[] { let b = [1]; b = a; b.push(1); return b; }", "must start as a new one"],
  ["two names for a changing array", "(a: Int): Int[] { const b = [a]; const c = b; b.push(1); return c; }", "no second name"],
  ["a changing array in a choice", "(a: Int): Int[] { const b = [a]; const c = a > 0 ? b : [1]; b.push(1); return c; }", "no second name"],
  ["another way to change an array", "(a: Int[]): Int[] { const b = [...a]; b.sort(); return b; }", "`.sort()`"],
  ["a loop over an array it changes", "(a: Int): Int[] { const b = [a]; for (const c of b) { b.push(c); } return b; }", "goes through"],
  ["an assignment inside an expression", "(a: Int): Int { let b = 0; return (b = a); }", "statement of its own"],
  ["a number too large", "(a: Int): Int { return 9007199254740993; }", "exactly"],
  ["a change to the caller's object", "(a: { b: Int }): Int { a.b = 1; return a.b; }", "{ ...a }"],
  ["a type parameter", "<T>(a: T): T { return a; }", "type parameters"],
  ["a union of objects", '(a: { k: "x"; v: Int } | { k: "y" }): Int { return 0; }', "union of objects"],
  ["a map", "(a: Map<string, Int>): Int { return a.size; }", "type `Map<string, Int>`"],
  ["a function that gives a function", "(a: Int): (b: Int) => Int { return (b) => b; }", "type `(b: Int) => Int`"],
  ["a call to itself", "(a: Int): Int { return a > 0 ? f(a - 1) : 0; }", "calls itself"],
  ["in", '(a: { b: Int }): boolean { return "b" in a; }', "Object.hasOwn"],
  ["whether two objects are the same one", "(a: { b: Int }, c: { b: Int }): boolean { return a === c; }", "same object"],
  ["the order of strings", '(a: string): boolean { return a < "b"; }', "order of strings"],
  ["the characters of a string", "(a: string): Int { let n = 0; for (const c of a) n = 1; return n; }", "whole characters"],
  ["do", "(a: Int): Int { let n = a; do { n = 0; } while (n > 0); return n; }", "use `while`"],
  ["try", "(a: Int): Int { try { return a; } catch { return 0; } }", "not supported"],
  ["a rest parameter", "(a: Int, ...b: Int[]): Int { return a; }", "rest parameter"],
  ["the time", "(a: Int): Int { return new Date().getTime(); }", "`new`"],
  ["output", "(a: Int): void { console.log(a); }", "`console.log`"],
  ["a fraction", "(a: Int): Int { return 0.5; }", "whole number"],
];

for (const [name, code, words] of CASES) {
  const [result] = await proveTexts({ "a.ts": `${HEAD}/** @proven */\nexport function f${code}\n` });
  const reason = result?.notes[0]?.text ?? "";
  eq(`${name} is refused`, `${result?.outcome ?? "nothing"}: ${reason.includes(words) ? words : reason}`, `refused: ${words}`);
  ok(`${name} is refused at its line`, result?.notes[0]?.place.line === 3 && result.notes[0].place.file.endsWith("a.ts"));
}

const MORE: Array<[string, string, string]> = [
  ["async", "/** @proven */\nexport async function f(a: Int) { return a; }", "async"],
  ["a method", "class A {\n  /** @proven */\n  f(a: Int): Int { return a; }\n}\nexport const b = A;", "top-level"],
  ["a rule that is not an expression", "/** @requires a is small */\nexport function f(a: Int): Int { return a; }", "not an expression"],
  ["a rule about an unknown name", "/** @requires b > 0 */\nexport function f(a: Int): Int { return a; }", "`b` is not"],
  ["another Math", "const Math = { abs: (a: Int) => a + 1 };\n/** @proven */\nexport function f(a: Int): Int { return Math.abs(a); }", "`Math` another meaning"],
];
for (const [name, code, words] of MORE) {
  const results = await proveTexts({ "a.ts": `${HEAD}${code}\n` });
  eq(`${name} is refused`, `${String(results.length)} ${results[0]?.outcome ?? "nothing"} ${String(results[0]?.notes[0]?.text.includes(words))}`, "1 refused true");
}

const SOURCE = `${HEAD}/** @requires a > 0 */\nexport function f(a: Int): Int {\n  let n = 0;\n  for (let i = 0; i < 3; i++) n = i;\n  return n;\n}\n`;
const PROOF = 'import { type Int, theorem, given, invariant } from "@lightstart/prove";\nimport { f } from "./a.ts";\n';
const PROOFS: Array<[string, string, string]> = [
  ["an invariant about an unknown variable", "invariant(f, 1, (gone: Int) => gone > 0);", "no variable `gone`"],
  ["an invariant for a loop that is not there", "invariant(f, 2, (n: Int) => n > 0);", "has 1 loop"],
  ["a theorem about nothing", 'theorem("t", (a: Int) => a === a);', "calls no function"],
  ["a theorem with no name of its own", 'theorem("t", (a: Int) => f(a) > 0); theorem("t", (a: Int) => f(a) > 0);', "another theorem"],
  ["a theorem that calls for each item", 'theorem("t", (l: Int[]) => l.every((a) => f(a) >= 0));', "inside a callback"],
  ["a theorem with a loop", 'theorem("t", (a: Int) => { for (;;) {} return f(a) > 0; });', "one `return`"],
  ["other code", "console.log(1);", "holds only"],
];
for (const [name, code, words] of PROOFS) {
  const results = await proveTexts({ "a.ts": SOURCE, "a.proof.ts": `${PROOF}${code}\n` });
  const refused = results.filter((r) => r.outcome === "refused");
  eq(`${name} is refused`, `${String(refused.length)} ${refused[0]?.notes[0]?.text.includes(words) === true ? words : (refused[0]?.notes[0]?.text ?? "")}`, `1 ${words}`);
}

const plain = await proveTexts({ "a.ts": "export const a = (b: any) => b;\n/** Something else. */\nexport class C {}\n" });
eq("code with no mark is left alone", String(plain.length), "0");
done();
