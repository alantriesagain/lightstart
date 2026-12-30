/**
 * @file Writes a unit as one Lean file: each function line by line, what each
 * must satisfy, and a proof script that is the same for all of them.
 */

import { INT } from "../form.ts";
import type { Constant, Expression, Fn, Loop, Statement, Theorem, Type, Unit, Variable } from "../form.ts";
import { changedBy, has, mapParts, partsOf, substitute } from "../read/flow.ts";
import { markName } from "../read/names.ts";
import { isPlain, typeOf } from "../read/types.ts";
import { both, createRules, sameNames } from "./rule.ts";
import type { Names, Rules } from "./rule.ts";
import { createTypes, integer } from "./types.ts";
import type { Types } from "./types.ts";

const indent = (lines: string[], by = 2): string[] => lines.map((line) => " ".repeat(by) + line);

/** The name of a function in the Lean file. */
export const leanName = (fn: Fn): string => `Source.«${fn.id}()»`;

/** Whether `statements` can end other than by reaching their end. */
const leaves = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || s.kind === "throw" || s.kind === "break" || s.kind === "continue" || (s.kind === "if" && (leaves(s.yes) || leaves(s.no))) || (s.kind === "loop" && returns(s.body)));

const returns = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || (s.kind === "if" && (returns(s.yes) || returns(s.no))) || (s.kind === "loop" && returns(s.body)));

const CALLS: ReadonlySet<Expression["kind"]> = new Set(["call"]);

/** How large a value may grow when a branch is written as one. */
const LARGEST = 60;

const sizeOf = (e: Expression): number => partsOf(e).reduce((size, part) => size + sizeOf(part), 1);

/** What `statements` leave in each variable they change, when they only assign and push; or null. */
const outcomeOf = (statements: Statement[]): Map<string, Expression> | null => {
  const now = new Map<string, Expression>();
  for (const s of statements) {
    if (s.kind !== "assign" && s.kind !== "push") return null;
    const own = substitute(s.value, now);
    const { type } = s.variable;
    const before: Expression = now.get(s.variable.name) ?? { kind: "variable", name: s.variable.name, type };
    const after: Expression = s.kind === "assign" ? own : { kind: "concat", left: before, right: { kind: "list", items: [own], type }, type };
    if (has(after, CALLS) || sizeOf(after) > LARGEST) return null;
    now.set(s.variable.name, after);
  }
  return now;
};

/** How each way of leaving a block is written. */
interface Ways {
  returned: (text: string) => string;
  broken: string[];
  continued: string[];
}

/** The first number of a fact the tool found by itself; a smaller one is a place in the source. */
export const FIRST_FACT = 1000000;

const factId = (loop: Loop, offset: number): number => FIRST_FACT + loop.at * 1000 + offset;

/** Writes one function's body. */
const writeBody = (fn: Fn, types: Types, rules: Rules, dropped: ReadonlySet<number>): string[] => {
  let count = 0;
  const temporary = (): string => `«#${String(++count)}»`;
  const text = (written: string, type: Type): Expression => ({ kind: "variable", name: written, type });

  /** Adds to `lines` what computes `e`, and gives the term that names it. */
  const value = (e: Expression, lines: string[]): string => {
    const step = (run: string): string => {
      const name = temporary();
      lines.push(`let ${name} ← ${run}`);
      return name;
    };
    const need = (goal: string, at: number, statement: string): void => {
      lines.push(`let _ ← Js.need .${goal} ${String(at)} ${statement}`);
    };
    /** `e` with every part computed first. */
    const settled = (): Expression => mapParts(e, (part) => text(value(part, lines), typeOf(part)), true);
    switch (e.kind) {
      case "operation": {
        const left = value(e.left, lines);
        return step(`Js.${e.operator} ${String(e.at)} ${left} ${value(e.right, lines)}`);
      }
      case "length":
        return step(`Js.length ${value(e.of, lines)}`);
      case "position": {
        const own = settled() as typeof e;
        lines.push(`let _ ← Js.length ${rules.value(own.of)}`);
        return rules.value(own);
      }
      case "item":
      case "letter": {
        const array = value(e.of, lines);
        const item = step(`Js.get ${String(e.at)} ${array} ${value(e.index, lines)}`);
        return e.kind === "item" ? item : `(#[${item}] : Js.Str)`;
      }
      case "unwrap": {
        const own = settled();
        need("present", e.at, rules.needs(own)[0] ?? "True");
        return rules.value(own);
      }
      case "cast": {
        const own = settled();
        need("cast", e.at, both(rules.needs(own)));
        return rules.value(own);
      }
      case "entry": {
        const own = settled() as typeof e;
        const key = rules.plainKey({ ...own, key: e.key.kind === "text" ? e.key : own.key });
        if (key !== null) need("inherited", e.at, key);
        return rules.value(own);
      }
      case "call": {
        const values = e.values.map((part) => value(part, lines)).join(" ");
        return step(`Js.call ${String(e.at)} (${leanName(e.fn)}.Requires ${values}) (${leanName(e.fn)} ${values})`);
      }
      case "map":
      case "filter":
      case "find":
      case "findIndex": {
        const own = settled() as typeof e;
        const inner = rules.needs(e.body, sameNames, true);
        if (e.kind === "findIndex") lines.push(`let _ ← Js.length ${rules.value(own.of)}`);
        if (inner.length > 0) need("each", e.at, `(Js.All (fun ${e.item.name} => ${both(inner)}) ${rules.value(own.of)})`);
        return rules.value(own);
      }
      case "choose": {
        const test = condition(e.test, lines);
        if (!has(e.yes, CALLS) && !has(e.no, CALLS)) {
          guard(e.yes, test, lines);
          guard(e.no, `¬${test}`, lines);
          return `(if ${test} then ${rules.value(e.yes)} else ${rules.value(e.no)})`;
        }
        const yes = finished(e.yes);
        const no = finished(e.no);
        if (yes.lines.length === 0 && no.lines.length === 0) return `(if ${test} then ${yes.text} else ${no.text})`;
        const name = temporary();
        lines.push(`let ${name} : ${types.name(e.type)} ← if ${test} then do`, ...indent([...yes.lines, `pure ${yes.text}`], 4), "  else do", ...indent([...no.lines, `pure ${no.text}`], 4));
        return name;
      }
      case "bool":
        return String(e.value);
      case "not":
      case "and":
      case "or":
      case "compare":
      case "same":
      case "missing":
      case "typeof":
      case "starts":
      case "ends":
      case "contains":
      case "includes":
      case "every":
      case "some":
        return `(decide ${condition(e, lines)})`;
      default:
        return rules.value(settled());
    }
  };

  /** Adds to `lines` what `e` needs wherever `test` holds, for a value written out in one piece. */
  const guard = (e: Expression, test: string, lines: string[]): void => {
    const sized = new Set<string>();
    const visit = (part: Expression): void => {
      if (part.kind === "length" || part.kind === "position" || part.kind === "findIndex") sized.add(rules.value(part.of));
      partsOf(part).forEach(visit);
    };
    if (has(e, new Set(["operation"]))) visit(e);
    for (const text of sized) lines.push(`let _ ← Js.length ${text}`);
    for (const { goal, at, text } of rules.obligations(e, sameNames, true)) lines.push(`let _ ← Js.need .${goal} ${String(at)} (${test} → ${text})`);
  };

  const finished = (e: Expression): { lines: string[]; text: string } => {
    const lines: string[] = [];
    const written = value(e, lines);
    return { lines, text: written };
  };

  /** Adds to `lines` what computes the test `e`, and gives it as a statement. */
  const condition = (e: Expression, lines: string[]): string => {
    switch (e.kind) {
      case "bool":
        return e.value ? "True" : "False";
      case "not":
        return `(¬${condition(e.value, lines)})`;
      case "and":
      case "or": {
        const left = condition(e.left, lines);
        if (!has(e.right, CALLS)) {
          guard(e.right, e.kind === "and" ? left : `¬${left}`, lines);
          return `(${left} ${e.kind === "and" ? "∧" : "∨"} ${rules.truth(e.right)})`;
        }
        const inner: string[] = [];
        const right = condition(e.right, inner);
        if (inner.length === 0) return `(${left} ${e.kind === "and" ? "∧" : "∨"} ${right})`;
        const name = temporary();
        const long = [...inner, `pure (decide ${right})`];
        lines.push(`let ${name} : Bool ← if ${left} then do`);
        lines.push(...indent(e.kind === "and" ? long : ["pure true"], 4), "  else do", ...indent(e.kind === "and" ? ["pure false"] : long, 4));
        return `(${name} = true)`;
      }
      case "starts":
      case "ends":
      case "contains":
        return rules.truth({ ...e, of: text(value(e.of, lines), typeOf(e.of)), part: e.part.kind === "text" ? e.part : text(value(e.part, lines), typeOf(e.part)) });
      case "every":
      case "some": {
        const of = text(value(e.of, lines), typeOf(e.of));
        const inner = rules.needs(e.body, sameNames, true);
        if (inner.length > 0) lines.push(`let _ ← Js.need .each ${String(e.at)} (Js.All (fun ${e.item.name} => ${both(inner)}) ${rules.value(of)})`);
        return rules.truth({ ...e, of });
      }
      case "compare":
      case "missing":
      case "typeof":
      case "includes":
        return rules.truth(mapParts(e, (part) => text(value(part, lines), typeOf(part))));
      case "same": {
        const left = value(e.left, lines);
        return `(${left} = ${value(e.right, lines)})`;
      }
      default:
        return `(${value(e, lines)} = true)`;
    }
  };

  const tuple = (state: Variable[]): string => (state.length === 0 ? "()" : state.length === 1 ? (state[0]?.name ?? "") : `(${state.map((v) => v.name).join(", ")})`);
  const part = (state: Variable[], i: number, from: string): string => (state.length === 1 ? from : `${from}${".2".repeat(i)}${i === state.length - 1 ? "" : ".1"}`);
  const unpack = (state: Variable[], from: string): string[] => state.map((variable, i) => `let ${variable.name} : ${types.name(variable.type)} := ${part(state, i, from)}`);
  const stateType = (state: Variable[]): string => (state.length === 0 ? "Unit" : state.map((v) => types.name(v.type)).join(" × "));

  const writeLoop = (loop: Loop, rest: Statement[], ways: Ways, end: string[]): string[] => {
    const lines: string[] = [];
    const { over } = loop;
    let turns = "";
    let counter: ((turn: string) => string) | null = null;
    if (over.kind !== "while") {
      const from = value(over.from, lines);
      const to = value(over.to, lines);
      const up = over.kind === "up";
      turns = up ? `(Js.turns ${from} ${to})` : `(Js.turns ${to} ${from})`;
      counter = (turn) => (up ? (from === integer(0) ? `(${turn} : Int)` : `(${from} + (${turn} : Int))`) : `(${from} - (${turn} : Int))`);
    }
    for (const { variable } of loop.growth) lines.push(`let ${markName(variable.name, "")} := ${variable.name}`);
    const namesAt = (turn: string): Names => (name) => {
      if (over.kind !== "while" && name === over.variable.name) return counter?.(turn) ?? name;
      const i = loop.state.findIndex((variable) => variable.name === name);
      return i === -1 ? name : part(loop.state, i, "s");
    };
    const names = namesAt("k");
    const typed = loop.state.flatMap((variable) => types.fact(variable.type, names(variable.name)));
    const facts = typed.length === 0 ? [] : [`Js.Fact ${String(loop.at)} ${both(typed)}`];
    const add = (offset: number, text: string): void => {
      const id = factId(loop, offset);
      if (!dropped.has(id)) facts.push(`Js.Fact ${String(id)} (${text})`);
    };
    for (const [i, { variable, least, most }] of loop.growth.entries()) {
      const measure = (name: string): string => (variable.type.kind === "int" ? name : `(${name}.size : Int)`);
      const now = measure(names(variable.name));
      const before = measure(markName(variable.name, ""));
      const by = (step: number): string => (step === 0 ? before : `${before} + ${integer(step)} * (k : Int)`);
      add(i, least === most ? `${now} = ${by(least)}` : `${by(least)} ≤ ${now} ∧ ${now} ≤ ${by(most)}`);
    }
    for (const [i, test] of loop.passed.entries()) add(100 + i, `Js.Before k (fun j => ${rules.fails(test, namesAt("j"))})`);
    for (const [i, guess] of loop.guesses.entries()) add(200 + i, rules.holds(guess, names));
    facts.push(...loop.invariants.map((invariant) => `Js.Fact ${String(invariant.at)} (${rules.holds(invariant.claim, names)})`));
    const inner: Ways = loop.exits ? { returned: (own) => `pure (.ret ${own})`, broken: [`pure (.stop ${tuple(loop.state)})`], continued: [`pure (.next ${tuple(loop.state)})`] } : { ...ways, continued: [`pure ${tuple(loop.state)}`] };
    const type = stateType(loop.state);
    const claim = `  (fun k s => ${facts.length === 0 ? "True" : facts.join(" ∧ ")})`;
    const opening = over.kind === "while" ? [] : [`let ${over.variable.name} : ${types.name(INT)} := ${counter?.("k") ?? ""}`];
    const body = [...unpack(loop.state, "s"), ...opening, ...block(loop.body, inner, inner.continued)];
    const head = loop.exits ? ` (ρ := ${types.name(fn.result)})` : "";
    const call =
      over.kind === "while"
        ? [`Js.whileLoop${head} (σ := ${type}) ${String(loop.at)} ${String(over.measure.at)}`, `  (fun s => ${rules.value(over.measure.value, names)})`, claim, "  (fun s => do", ...indent([...unpack(loop.state, "s"), ...tested(over.test)], 4), "  )", "  (fun k s => do", ...indent(body, 4), `  ) ${tuple(loop.state)}`]
        : [`Js.${loop.exits ? "loopRet" : "loop"}${head} (σ := ${type}) ${String(loop.at)} ${turns}`, claim, "  (fun k s => do", ...indent(body, 4), `  ) ${tuple(loop.state)}`];
    const after = [...unpack(loop.state, "s"), ...block(rest, ways, end)];
    if (!loop.exits) return [...lines, `let s ← ${call[0] ?? ""}`, ...call.slice(1), ...after];
    if (!returns(loop.body)) return [...lines, `let r ← ${call[0] ?? ""}`, ...call.slice(1), `let s : ${type} := Js.Step.state r ${tuple(loop.state)}`, ...after];
    return [...lines, `let r ← ${call[0] ?? ""}`, ...call.slice(1), "match r with", `| .ret v => ${ways.returned("v")}`, "| .stop s | .next s => do", ...indent(after, 4)];
  };

  const tested = (e: Expression): string[] => {
    const lines: string[] = [];
    const test = condition(e, lines);
    return [...lines, `pure (decide ${test})`];
  };

  /** Writes `statements`, then `end` where they do not leave. */
  const block = (statements: Statement[], ways: Ways, end: string[]): string[] => {
    const lines: string[] = [];
    for (const [i, s] of statements.entries()) {
      const rest = statements.slice(i + 1);
      switch (s.kind) {
        case "return": {
          const written = value(s.value, lines);
          return [...lines, ways.returned(written)];
        }
        case "throw":
          return [...lines, `Js.throw_ ${String(s.at)}`];
        case "break":
          return [...lines, ...ways.broken];
        case "continue":
          return [...lines, ...ways.continued];
        case "evaluate":
          value(s.value, lines);
          break;
        case "assign": {
          const written = value(s.value, lines);
          lines.push(`let ${s.variable.name} : ${types.name(s.variable.type)} := ${written}`);
          break;
        }
        case "push": {
          const written = value(s.value, lines);
          lines.push(`let ${s.variable.name} := ${s.variable.name}.push ${written}`);
          break;
        }
        case "put": {
          const index = value(s.index, lines);
          const written = value(s.value, lines);
          lines.push(`let ${s.variable.name} ← Js.set ${String(s.at)} ${s.variable.name} ${index} ${written}`);
          break;
        }
        case "if": {
          const test = condition(s.test, lines);
          if (leaves(s.yes) || leaves(s.no)) return [...lines, `if ${test} then do`, ...indent(block([...s.yes, ...rest], ways, end), 4), "else do", ...indent(block([...s.no, ...rest], ways, end), 4)];
          const state = changedBy([s]);
          const yes = outcomeOf(s.yes);
          const no = outcomeOf(s.no);
          if (yes !== null && no !== null) {
            for (const [branch, own] of [[test, s.yes], [`¬${test}`, s.no]] as const) {
              const now = new Map<string, Expression>();
              for (const part of own) {
                if (part.kind !== "assign" && part.kind !== "push") continue;
                guard(substitute(part.value, now), branch, lines);
                const after = outcomeOf(own.slice(0, own.indexOf(part) + 1))?.get(part.variable.name);
                if (after !== undefined) now.set(part.variable.name, after);
              }
            }
            const kept = (variable: Variable, from: Map<string, Expression>): string => rules.value(from.get(variable.name) ?? { kind: "variable", name: variable.name, type: variable.type });
            const values = state.map((variable) => `(if ${test} then ${kept(variable, yes)} else ${kept(variable, no)})`);
            if (state.length === 1 && state[0] !== undefined) lines.push(`let ${state[0].name} : ${types.name(state[0].type)} := ${values[0] ?? ""}`);
            else if (state.length > 1) lines.push(`let s : ${stateType(state)} := (${values.join(", ")})`, ...unpack(state, "s"));
            break;
          }
          const finish = [`pure ${tuple(state)}`];
          lines.push(`let s : ${stateType(state)} ← if ${test} then do`, ...indent(block(s.yes, ways, finish), 4), "  else do", ...indent(block(s.no, ways, finish), 4), ...unpack(state, "s"));
          break;
        }
        case "loop":
          return [...lines, ...writeLoop(s, rest, ways, end)];
      }
    }
    return [...lines, ...end];
  };

  return block(fn.body, { returned: (written) => `pure ${written}`, broken: [], continued: [] }, ["Js.unreachable"]);
};

const comment = (text: string): string => `/-- ${text.replace(/-\//g, "- /").replace(/\/-/g, "/ -")} -/`;

/** What a Lean file holds: its text, and which function or theorem each of its proofs is for. */
export interface Written {
  text: string;
  proofs: Map<string, Fn | Theorem>;
}

/** Finds the constants `functions` and `theorems` use. */
const constantsOf = (roots: unknown[]): Constant[] => {
  const found = new Map<string, Constant>();
  const seen = new Set<object>();
  const visit = (part: unknown): void => {
    if (typeof part !== "object" || part === null || seen.has(part)) return;
    seen.add(part);
    if ("kind" in part && part.kind === "constant" && "constant" in part) {
      const constant = part.constant as Constant;
      found.set(constant.id, constant);
      return;
    }
    Object.values(part).forEach(visit);
  };
  roots.forEach(visit);
  return [...found.values()];
};

/** The most entries a table can have for a proof to look at each of them from the start. Of a larger one it first uses only that every value has the table's type. */
const OPENED = 8;

/** The definitions of `unit`: its types, its constants, and each function with what it requires. */
export const writeDefinitions = (unit: Unit, types: Types = createTypes(), rules: Rules = createRules(types)): string[] => {
  const binders = (parameters: Variable[]): string => parameters.map((parameter) => ` (${parameter.name} : ${types.name(parameter.type)})`).join("");
  const constants = constantsOf([unit.functions, unit.theorems]).flatMap((constant) => {
    const name = `Source.«${constant.id} =»`;
    const { type } = constant;
    const entries = type.kind === "table" && constant.value instanceof Map ? constant.value.size : 0;
    const [fact] = entries > OPENED ? types.fact(type, name) : [];
    return [
      `@[${fact === undefined ? "grind" : "js_table"}] def ${name} : ${types.name(type)} :=`,
      `  ${types.write(constant.value, type)}`,
      ...(fact === undefined ? [] : [`theorem Source.«${constant.id} = is» : ${fact} := by`, `  unfold ${name}`, `  exact ${"Js.Table.Is.put (".repeat(entries)}Js.Table.Is.empty${") (by grind)".repeat(entries)}`, `grind_pattern Source.«${constant.id} = is» => ${name}`]),
      "",
    ];
  });
  const functions = unit.functions.flatMap((fn) => [
    comment(`The inputs \`${fn.name}\` allows`),
    `@[grind] def ${leanName(fn)}.Requires${binders(fn.parameters)} : Prop :=`,
    `  ${both([...fn.parameters.flatMap((parameter) => types.fact(parameter.type, parameter.name)), ...fn.requires.map((rule) => rules.allows(rule))])}`,
    "",
    comment(`\`${fn.name}\`, from ${fn.file.split("/").pop() ?? ""}`),
    `def ${leanName(fn)}${binders(fn.parameters)} : Run ${types.name(fn.result)} := do`,
    ...indent(writeBody(fn, types, rules, unit.dropped)),
    "",
  ]);
  return [...types.lines, ...constants, ...functions];
};

/** The functions `fns` run: themselves, and what they call. */
export const reachedBy = (fns: Fn[]): Set<Fn> => {
  const reached = new Set<Fn>();
  const seen = new Set<object>();
  const visit = (part: unknown): void => {
    if (typeof part !== "object" || part === null || seen.has(part)) return;
    seen.add(part);
    if ("kind" in part && part.kind === "call" && "fn" in part) add(part.fn as Fn);
    Object.values(part).forEach(visit);
  };
  const add = (fn: Fn): void => {
    if (reached.has(fn)) return;
    reached.add(fn);
    visit(fn.body);
  };
  fns.forEach(add);
  return reached;
};

/** The fields `parts` read or make, or null when whole objects are compared, which takes every field. */
const fieldsIn = (parts: unknown[]): Set<string> | null => {
  const names = new Set<string>();
  const seen = new Set<object>();
  let all = false;
  const visit = (part: unknown): void => {
    if (typeof part !== "object" || part === null || seen.has(part)) return;
    seen.add(part);
    if ("kind" in part) {
      const e = part as Expression;
      if (e.kind === "field") names.add(e.name);
      else if (e.kind === "record") e.fields.forEach((field) => "value" in field && names.add(field.name));
      else if (e.kind === "same" && !isPlain(typeOf(e.left))) all = true;
    }
    Object.values(part).forEach(visit);
  };
  parts.forEach(visit);
  return all ? null : names;
};

/** Writes `unit` as a Lean file that imports the library, with only the functions and fields its proofs can reach. */
export const writeUnit = (whole: Unit): Written => {
  const reached = reachedBy([...whole.asked, ...whole.theorems.flatMap((theorem) => theorem.steps.flatMap((step) => (step.kind === "call" ? [step.fn] : [])))]);
  const unit: Unit = { ...whole, functions: whole.functions.filter((fn) => reached.has(fn)) };
  const proofs = new Map<string, Fn | Theorem>();
  const types = createTypes(fieldsIn([unit.functions.map((fn) => [fn.body, fn.requires]), unit.theorems.map((theorem) => [theorem.steps, theorem.claim])]));
  const rules = createRules(types);
  const binders = (parameters: Variable[]): string => parameters.map((parameter) => ` (${parameter.name} : ${types.name(parameter.type)})`).join("");
  const statements: string[] = [];
  const prove = (name: string, about: Fn | Theorem, title: string, statement: string[], unfold: Fn[]): void => {
    proofs.set(name, about);
    const names = [...new Set(unfold.map(leanName))];
    statements.push(comment(title), `theorem ${name}${statement.join("\n    ")} := by`, `  unfold ${names.map((n) => `${n}.Requires`).join(" ")}`, "  js_prove", `#print axioms ${name}`, "");
  };
  unit.asked.forEach((fn, i) => {
    const values = fn.parameters.map((parameter) => parameter.name).join(" ");
    prove(`safe_${String(i + 1)}`, fn, `\`${fn.name}\` is safe`, [`${binders(fn.parameters)} :`, `${leanName(fn)}.Requires ${values} →`, ...(fn.assumed ?? []).flatMap((type, at) => types.fact(type, fn.parameters[at]?.name ?? "")).map((fact) => `${fact} →`), `Proven ${fn.throws ? "True" : "False"} (${leanName(fn)} ${values}) fun r => At .result ${String(fn.at)} (${both(types.fact(fn.result, "r"))})`], [fn]);
  });
  unit.theorems.forEach((theorem, i) => {
    const used: Fn[] = [];
    const statement = [`${binders(theorem.parameters)} :`, `${both(theorem.parameters.flatMap((parameter) => types.fact(parameter.type, parameter.name)))} →`];
    let closing = "";
    for (const step of theorem.steps) {
      if (step.kind === "given") {
        statement.push(`${rules.allows(step.condition)} →`);
        continue;
      }
      used.push(step.fn);
      const values = step.values.map((e) => rules.value(e)).join(" ");
      const required = step.values.flatMap((e) => rules.needs(e));
      if (required.length > 0) statement.push(`${both(required)} →`);
      const run = `(${leanName(step.fn)} ${values})`;
      statement.push(`${leanName(step.fn)}.Requires ${values} →`, `Proven False ${step.caught ? `(Js.caught ${run})` : run} (fun ${step.result.name} =>`);
      closing += ")";
    }
    statement.push(`At .claim ${String(theorem.at)} (${rules.holds(theorem.claim)})${closing}`);
    prove(`theorem_${String(i + 1)}`, theorem, theorem.title, statement, used);
  });
  const definitions = writeDefinitions(unit, types, rules);
  const lines = ["import Prove", "open Js", "set_option linter.unusedVariables false", "set_option maxRecDepth 8000", "set_option maxHeartbeats 400000", "noncomputable section", "", ...definitions, ...statements];
  return { text: `${lines.join("\n")}\n`, proofs };
};
