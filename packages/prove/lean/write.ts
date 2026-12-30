/**
 * @file Writes a unit as one Lean file: each function line by line, what each
 * must satisfy, and a proof script that is the same for all of them.
 */

import type { Comparison, Expression, Fn, Loop, Operator, Statement, Theorem, Type, Unit, Variable } from "../form.ts";
import { changedBy } from "../read/source.ts";

const TYPES: Record<Type, string> = { int: "Int", bool: "Bool", ints: "Array Int", bools: "Array Bool" };
const SIGNS: Record<Comparison, string> = { "<": "<", "<=": "≤", ">": ">", ">=": "≥", "===": "=", "!==": "≠" };
const OPPOSITE: Record<Comparison, Comparison> = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "===": "!==", "!==": "===" };
const PURE: Record<Operator, (left: string, right: string) => string> = {
  add: (left, right) => `(${left} + ${right})`,
  sub: (left, right) => `(${left} - ${right})`,
  mul: (left, right) => `(${left} * ${right})`,
  idiv: (left, right) => `(${left}.fdiv ${right})`,
  rem: (left, right) => `(${left}.tmod ${right})`,
};

const integer = (value: number): string => `(${String(value)} : Int)`;

/** What a variable is called where a rule is written. */
type Names = (name: string) => string;
const same: Names = (name) => name;

const both = (parts: string[]): string => (parts.length === 0 ? "True" : parts.length === 1 ? (parts[0] ?? "") : `(${parts.join(" ∧ ")})`);

/** A rule's value, with what must hold for it to have one. */
interface Value {
  text: string;
  needs: string[];
}

const valueOf = (e: Expression, names: Names): Value => {
  switch (e.kind) {
    case "int":
      return { text: integer(e.value), needs: [] };
    case "variable":
      return { text: names(e.name), needs: [] };
    case "operation": {
      const left = valueOf(e.left, names);
      const right = valueOf(e.right, names);
      const divides = e.operator === "idiv" || e.operator === "rem";
      return { text: PURE[e.operator](left.text, right.text), needs: [...left.needs, ...right.needs, ...(divides ? [`${right.text} ≠ 0`] : [])] };
    }
    case "negate": {
      const value = valueOf(e.value, names);
      return { text: `(-${value.text})`, needs: value.needs };
    }
    case "absolute": {
      const value = valueOf(e.value, names);
      return { text: `(max ${value.text} (-${value.text}))`, needs: value.needs };
    }
    case "least":
    case "greatest": {
      const left = valueOf(e.left, names);
      const right = valueOf(e.right, names);
      return { text: `(${e.kind === "least" ? "min" : "max"} ${left.text} ${right.text})`, needs: [...left.needs, ...right.needs] };
    }
    case "length": {
      const array = valueOf(e.array, names);
      return { text: `(${array.text}.size : Int)`, needs: array.needs };
    }
    case "sum": {
      const array = valueOf(e.array, names);
      return { text: `${array.text}.sum`, needs: array.needs };
    }
    case "item": {
      const array = valueOf(e.array, names);
      const index = valueOf(e.index, names);
      return { text: `${array.text}[${index.text}.toNat]!`, needs: [...array.needs, ...index.needs, `(0 ≤ ${index.text} ∧ ${index.text} < ${array.text}.size)`] };
    }
    case "choose": {
      const yes = valueOf(e.yes, names);
      const no = valueOf(e.no, names);
      const test = holds(e.test, names);
      const needs = [...yes.needs.map((need) => `(${test} → ${need})`), ...no.needs.map((need) => `(¬${test} → ${need})`)];
      return { text: `(if ${test} then ${yes.text} else ${no.text})`, needs: canFail(e.test) ? [`(${test} ∨ ${fails(e.test, names)})`, ...needs] : needs };
    }
    default:
      return { text: `(decide ${holds(e, names)})`, needs: canFail(e) ? [`(${holds(e, names)} ∨ ${fails(e, names)})`] : [] };
  }
};

/** Whether a rule may have no value for some inputs: it reads an array or divides. */
const canFail = (e: Expression): boolean => e.kind === "item" || (e.kind === "operation" && (e.operator === "idiv" || e.operator === "rem")) || Object.values(e).some((part: unknown) => typeof part === "object" && part !== null && "kind" in part && canFail(part as Expression));

/** The statement that a rule has a value and is true. */
export const holds = (e: Expression, names: Names = same): string => {
  switch (e.kind) {
    case "bool":
      return e.value ? "True" : "False";
    case "not":
      return fails(e.value, names);
    case "and":
      return `(${holds(e.left, names)} ∧ ${holds(e.right, names)})`;
    case "or":
      return canFail(e.left) ? `(${holds(e.left, names)} ∨ (${fails(e.left, names)} ∧ ${holds(e.right, names)}))` : `(${holds(e.left, names)} ∨ ${holds(e.right, names)})`;
    case "compare": {
      const left = valueOf(e.left, names);
      const right = valueOf(e.right, names);
      return both([...left.needs, ...right.needs, `${left.text} ${SIGNS[e.operator]} ${right.text}`]);
    }
    case "same": {
      const equal = `(${holds(e.left, names)} ↔ ${holds(e.right, names)})`;
      return canFail(e) ? `((${holds(e.left, names)} ∧ ${holds(e.right, names)}) ∨ (${fails(e.left, names)} ∧ ${fails(e.right, names)}))` : equal;
    }
    case "every":
    case "some": {
      const array = valueOf(e.array, names);
      const quantifier = e.kind === "every" ? `∀ ${e.item} ∈ ${array.text}, ${holds(e.body, names)}` : `∃ ${e.item} ∈ ${array.text}, ${holds(e.body, names)}`;
      return both([...array.needs, `(${quantifier})`]);
    }
    case "includes": {
      const array = valueOf(e.array, names);
      const value = valueOf(e.value, names);
      return both([...array.needs, ...value.needs, `${value.text} ∈ ${array.text}`]);
    }
    case "choose": {
      const test = holds(e.test, names);
      const other = fails(e.test, names);
      return `((${test} ∧ ${holds(e.yes, names)}) ∨ (${other} ∧ ${holds(e.no, names)}))`;
    }
    default: {
      const value = valueOf(e, names);
      return both([...value.needs, `${value.text} = true`]);
    }
  }
};

/** The statement that a rule has a value and is false. */
const fails = (e: Expression, names: Names): string => {
  switch (e.kind) {
    case "bool":
      return e.value ? "False" : "True";
    case "not":
      return holds(e.value, names);
    case "and":
      return canFail(e.left) ? `(${fails(e.left, names)} ∨ (${holds(e.left, names)} ∧ ${fails(e.right, names)}))` : `(${fails(e.left, names)} ∨ ${fails(e.right, names)})`;
    case "or":
      return `(${fails(e.left, names)} ∧ ${fails(e.right, names)})`;
    case "compare":
      return holds({ ...e, operator: OPPOSITE[e.operator] }, names);
    case "same":
      return `((${holds(e.left, names)} ∧ ${fails(e.right, names)}) ∨ (${fails(e.left, names)} ∧ ${holds(e.right, names)}))`;
    case "every":
    case "some": {
      const array = valueOf(e.array, names);
      const quantifier = e.kind === "every" ? `∃ ${e.item} ∈ ${array.text}, ${fails(e.body, names)}` : `∀ ${e.item} ∈ ${array.text}, ${fails(e.body, names)}`;
      return both([...array.needs, `(${quantifier})`]);
    }
    case "includes": {
      const array = valueOf(e.array, names);
      const value = valueOf(e.value, names);
      return both([...array.needs, ...value.needs, `¬(${value.text} ∈ ${array.text})`]);
    }
    case "choose": {
      const test = holds(e.test, names);
      return `((${test} ∧ ${fails(e.yes, names)}) ∨ (${fails(e.test, names)} ∧ ${fails(e.no, names)}))`;
    }
    default: {
      const value = valueOf(e, names);
      return both([...value.needs, `${value.text} = false`]);
    }
  }
};

/**
 * What an assumption tells a proof: that the rule is not false. Where the rule
 * has no value, as in `list[0] > 1` for an empty list, the proof must still
 * cover the input.
 */
const allows = (e: Expression): string => (canFail(e) ? `¬${fails(e, same)}` : holds(e));

/** What a value's type says about it. */
const typeFact = (type: Type, text: string): string[] => (type === "int" ? [`IsInt ${text}`] : type === "ints" ? [`Ints ${text}`] : []);

const indent = (lines: string[], by = 2): string[] => lines.map((line) => " ".repeat(by) + line);

/** Writes one function's body. */
const writeBody = (fn: Fn): string[] => {
  let count = 0;
  const temporary = (): string => `t'${String(++count)}`;

  /** Adds to `lines` what computes `e`, and gives the term that names it. */
  const value = (e: Expression, lines: string[]): string => {
    const step = (text: string): string => {
      const name = temporary();
      lines.push(`let ${name} ← ${text}`);
      return name;
    };
    switch (e.kind) {
      case "int":
        return integer(e.value);
      case "bool":
        return String(e.value);
      case "variable":
        return e.name;
      case "operation": {
        const left = value(e.left, lines);
        return step(`Js.${e.operator} ${String(e.at)} ${left} ${value(e.right, lines)}`);
      }
      case "negate":
        return `(-${value(e.value, lines)})`;
      case "absolute": {
        const inner = value(e.value, lines);
        return `(max ${inner} (-${inner}))`;
      }
      case "least":
      case "greatest": {
        const left = value(e.left, lines);
        return `(${e.kind === "least" ? "min" : "max"} ${left} ${value(e.right, lines)})`;
      }
      case "length":
        return step(`Js.length ${String(e.at)} ${value(e.array, lines)}`);
      case "item": {
        const array = value(e.array, lines);
        return step(`Js.get ${String(e.at)} ${array} ${value(e.index, lines)}`);
      }
      case "list":
        return `(#[${e.items.map((item) => value(item, lines)).join(", ")}] : ${TYPES[e.type]})`;
      case "choose": {
        const test = condition(e.test, lines);
        const name = temporary();
        lines.push(`let ${name} : ${TYPES[e.type]} ← if ${test} then do`);
        lines.push(...indent(finished(e.yes), 4), "  else do", ...indent(finished(e.no), 4));
        return name;
      }
      default:
        return `(decide ${condition(e, lines)})`;
    }
  };

  const finished = (e: Expression): string[] => {
    const lines: string[] = [];
    const text = value(e, lines);
    return [...lines, `pure ${text}`];
  };

  /** Adds to `lines` what computes the test `e`, and gives it as a statement. */
  const condition = (e: Expression, lines: string[]): string => {
    switch (e.kind) {
      case "bool":
        return e.value ? "True" : "False";
      case "not":
        return `(¬${condition(e.value, lines)})`;
      case "compare": {
        const left = value(e.left, lines);
        return `(${left} ${SIGNS[e.operator]} ${value(e.right, lines)})`;
      }
      case "same": {
        const left = value(e.left, lines);
        return `(${left} = ${value(e.right, lines)})`;
      }
      case "and":
      case "or": {
        const left = condition(e.left, lines);
        const inner: string[] = [];
        const right = condition(e.right, inner);
        if (inner.length === 0) return `(${left} ${e.kind === "and" ? "∧" : "∨"} ${right})`;
        const name = temporary();
        const long = [...inner, `pure (decide ${right})`];
        lines.push(`let ${name} : Bool ← if ${left} then do`);
        lines.push(...indent(e.kind === "and" ? long : ["pure true"], 4), "  else do", ...indent(e.kind === "and" ? ["pure false"] : long, 4));
        return `(${name} = true)`;
      }
      default:
        return `(${value(e, lines)} = true)`;
    }
  };

  const tuple = (state: Variable[]): string => (state.length === 0 ? "()" : state.length === 1 ? (state[0]?.name ?? "") : `(${state.map((v) => v.name).join(", ")})`);
  const part = (state: Variable[], i: number, from: string): string => (state.length === 1 ? from : `${from}${".2".repeat(i)}${i === state.length - 1 ? "" : ".1"}`);
  const unpack = (state: Variable[], from: string): string[] => state.map((variable, i) => `let ${variable.name} : ${TYPES[variable.type]} := ${part(state, i, from)}`);
  const stateType = (state: Variable[]): string => (state.length === 0 ? "Unit" : state.map((v) => TYPES[v.type]).join(" × "));

  const writeLoop = (loop: Loop, rest: Statement[], returned: (text: string) => string, end: string[]): string[] => {
    const lines: string[] = [];
    let turns: string;
    let counter = "";
    let array = "";
    if (loop.over.kind === "items") {
      array = value(loop.over.array, lines);
      turns = `${array}.size`;
    } else {
      const from = value(loop.over.from, lines);
      const to = value(loop.over.to, lines);
      const up = loop.over.kind === "up";
      turns = up ? `(Js.turns ${from} ${to})` : `(Js.turns ${to} ${from})`;
      counter = up ? (from === integer(0) ? "(k : Int)" : `(${from} + (k : Int))`) : `(${from} - (k : Int))`;
    }
    for (const { variable } of loop.growth) lines.push(`let ${variable.name}' := ${variable.name}`);
    const names: Names = (name) => {
      if (name === loop.variable.name) return counter;
      const i = loop.state.findIndex((variable) => variable.name === name);
      return i === -1 ? name : part(loop.state, i, "s");
    };
    const facts = loop.state.flatMap((variable) => typeFact(variable.type, names(variable.name)));
    for (const { variable, least, most } of loop.growth) {
      const measure = (name: string): string => (variable.type === "int" ? name : `(${name}.size : Int)`);
      const now = measure(names(variable.name));
      const before = measure(`${variable.name}'`);
      const by = (step: number): string => (step === 0 ? before : `${before} + ${integer(step)} * (k : Int)`);
      facts.push(...(least === most ? [`${now} = ${by(least)}`] : [`${by(least)} ≤ ${now}`, `${now} ≤ ${by(most)}`]));
    }
    facts.push(...loop.invariants.map((invariant) => holds(invariant.claim, names)));
    const kind = loop.returns ? "loopRet" : "loop";
    const type = stateType(loop.state);
    const next = loop.returns ? `pure (.next ${tuple(loop.state)})` : `pure ${tuple(loop.state)}`;
    const body = [...unpack(loop.state, "s"), loop.over.kind === "items" ? `let ${loop.variable.name} ← Js.get ${String(loop.at)} ${array} (k : Int)` : `let ${loop.variable.name} : Int := ${counter}`, ...block(loop.body, loop.returns ? (text) => `pure (.ret ${text})` : returned, [next])];
    const call = [`Js.${kind}${loop.returns ? ` (ρ := ${TYPES[fn.result]})` : ""} (σ := ${type}) ${String(loop.at)} ${turns}`, `  (fun k s => ${facts.length === 0 ? "True" : facts.join(" ∧ ")})`, "  (fun k s => do", ...indent(body, 4), `  ) ${tuple(loop.state)}`];
    const after = [...unpack(loop.state, "s"), ...block(rest, returned, end)];
    if (!loop.returns) return [...lines, `let s ← ${call[0] ?? ""}`, ...call.slice(1), ...after];
    return [...lines, `let r ← ${call[0] ?? ""}`, ...call.slice(1), "match r with", `| .ret v => ${returned("v")}`, "| .next s => do", ...indent(after, 4)];
  };

  /** Writes `statements`, then `end` where they do not return. */
  const block = (statements: Statement[], returned: (text: string) => string, end: string[]): string[] => {
    const lines: string[] = [];
    for (const [i, s] of statements.entries()) {
      const rest = statements.slice(i + 1);
      if (s.kind === "return") {
        const text = value(s.value, lines);
        return [...lines, returned(text)];
      }
      if (s.kind === "assign") {
        const text = value(s.value, lines);
        lines.push(`let ${s.variable.name} : ${TYPES[s.variable.type]} := ${text}`);
      } else if (s.kind === "push") {
        const text = value(s.value, lines);
        lines.push(`let ${s.variable.name} := ${s.variable.name}.push ${text}`);
      } else if (s.kind === "put") {
        const index = value(s.index, lines);
        const text = value(s.value, lines);
        lines.push(`let ${s.variable.name} ← Js.set ${String(s.at)} ${s.variable.name} ${index} ${text}`);
      } else if (s.kind === "if") {
        const test = condition(s.test, lines);
        if (returns(s.yes) || returns(s.no)) return [...lines, `if ${test} then do`, ...indent(block([...s.yes, ...rest], returned, end), 4), "else do", ...indent(block([...s.no, ...rest], returned, end), 4)];
        const state = changedBy([s]);
        const finish = [`pure ${tuple(state)}`];
        lines.push(`let s : ${stateType(state)} ← if ${test} then do`, ...indent(block(s.yes, returned, finish), 4), "  else do", ...indent(block(s.no, returned, finish), 4), ...unpack(state, "s"));
      } else return [...lines, ...writeLoop(s, rest, returned, end)];
    }
    return [...lines, ...end];
  };

  return block(fn.body, (text) => `pure ${text}`, []);
};

const returns = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || (s.kind === "if" && (returns(s.yes) || returns(s.no))) || (s.kind === "loop" && s.returns));

const binders = (parameters: Variable[]): string => parameters.map((parameter) => ` (${parameter.name} : ${TYPES[parameter.type]})`).join("");

const assumed = (parameters: Variable[]): string[] => parameters.flatMap((parameter) => [...typeFact(parameter.type, parameter.name), ...(parameter.type === "ints" || parameter.type === "bools" ? [`Fits ${parameter.name}`] : [])]);

/** The name of a function in the Lean file. */
export const leanName = (fn: Fn): string => `Source.«${fn.name}»`;

const comment = (text: string): string => `/-- ${text.replace(/-\//g, "- /").replace(/\/-/g, "/ -")} -/`;

/** What a Lean file holds: its text, and which function or theorem each of its proofs is for. */
export interface Written {
  text: string;
  proofs: Map<string, Fn | Theorem>;
}

/** The definitions of `unit`: each function and what it requires. */
export const writeDefinitions = (unit: Unit): string[] =>
  unit.functions.flatMap((fn) => [
    comment(`\`${fn.name}\`, from ${unit.source.split("/").pop() ?? ""}`),
    `def ${leanName(fn)}${binders(fn.parameters)} : Run (${TYPES[fn.result]}) := do`,
    ...indent(writeBody(fn)),
    "",
    comment(`The inputs \`${fn.name}\` allows`),
    `def ${leanName(fn)}.Requires${binders(fn.parameters)} : Prop :=`,
    `  ${both([...assumed(fn.parameters), ...fn.requires.map(allows)])}`,
    "",
  ]);

/** Writes `unit` as a Lean file that imports the library. */
export const writeUnit = (unit: Unit): Written => {
  const proofs = new Map<string, Fn | Theorem>();
  const lines = ["import Prove", "open Js", "set_option linter.unusedVariables false", "set_option maxRecDepth 4000", "", ...writeDefinitions(unit)];
  const prove = (name: string, about: Fn | Theorem, title: string, statement: string[], unfold: Fn[]): void => {
    proofs.set(name, about);
    const names = [...new Set(unfold.map(leanName))];
    lines.push(comment(title), `theorem ${name}${statement.join("\n    ")} := by`, `  unfold ${names.flatMap((n) => [n, `${n}.Requires`]).join(" ")}`, "  js_prove", `#print axioms ${name}`, "");
  };
  unit.functions.forEach((fn, i) => {
    const values = fn.parameters.map((parameter) => parameter.name).join(" ");
    const fact = both(typeFact(fn.result, "r"));
    prove(`safe_${String(i + 1)}`, fn, `\`${fn.name}\` is safe`, [`${binders(fn.parameters)} :`, `${leanName(fn)}.Requires ${values} →`, `Proven (${leanName(fn)} ${values}) fun r => At .result ${String(fn.at)} (${fact})`], [fn]);
  });
  unit.theorems.forEach((theorem, i) => {
    const used: Fn[] = [];
    const statement = [`${binders(theorem.parameters)} :`, `${both(assumed(theorem.parameters))} →`];
    let closing = "";
    for (const step of theorem.steps) {
      if (step.kind === "given") {
        statement.push(`${allows(step.condition)} →`);
        continue;
      }
      used.push(step.fn);
      const values = step.values.map((e) => valueOf(e, same).text).join(" ");
      statement.push(`${leanName(step.fn)}.Requires ${values} →`, `Proven (${leanName(step.fn)} ${values}) (fun ${step.result.name} =>`);
      closing += ")";
    }
    statement.push(`At .claim ${String(theorem.at)} (${holds(theorem.claim)})${closing}`);
    prove(`theorem_${String(i + 1)}`, theorem, theorem.title, statement, used);
  });
  return { text: `${lines.join("\n")}\n`, proofs };
};
