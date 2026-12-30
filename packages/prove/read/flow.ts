/** @file What a function's statements change, read and leave by, and the facts about a loop that follow from them. */

import ts from "typescript";
import type { Expression, Growth, Statement, Variable } from "../form.ts";
import { bare } from "./expression.ts";

const MUTATORS = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin", "set", "delete", "add", "clear"]);

/** The arrays and objects `body` changes, by name; with `anywhere`, also through a part of them. */
export const changedNames = (body: ts.Node, anywhere: boolean): Set<string> => {
  const changed = new Set<string>();
  const add = (node: ts.Expression): void => {
    const inner = bare(node);
    if (ts.isIdentifier(inner)) changed.add(inner.text);
    else if (anywhere && (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner))) add(inner.expression);
  };
  const target = (node: ts.Expression): void => {
    const inner = bare(node);
    if (ts.isElementAccessExpression(inner) || ts.isPropertyAccessExpression(inner)) add(inner.expression);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && (MUTATORS.has(node.expression.name.text) || (ts.isExpressionStatement(node.parent) && !anywhere))) add(node.expression.expression);
    if (ts.isCallExpression(node) && node.expression.getText() === "Object.assign" && node.arguments[0] !== undefined) add(node.arguments[0]);
    if (ts.isDeleteExpression(node)) target(node.expression);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) target(node.left);
    if ((ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) target(node.operand);
    ts.forEachChild(node, visit);
  };
  visit(body);
  return changed;
};

/** Whether `statements` can leave the loop they are in, or the function, before their end. */
export const mayExit = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || s.kind === "break" || (s.kind === "if" && (mayExit(s.yes) || mayExit(s.no))) || (s.kind === "loop" && mayReturn(s.body)));

/** Whether `statements` can return from the function. */
export const mayReturn = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || (s.kind === "if" && (mayReturn(s.yes) || mayReturn(s.no))) || (s.kind === "loop" && mayReturn(s.body)));

/** The variables `statements` change that were declared before them. */
export const changedBy = (statements: Statement[]): Variable[] => {
  const declared = new Set<string>();
  const changed = new Map<string, Variable>();
  const add = (variable: Variable): void => {
    if (!declared.has(variable.name)) changed.set(variable.name, variable);
  };
  const visit = (list: Statement[]): void => {
    for (const s of list) {
      if (s.kind === "assign" && s.declares) declared.add(s.variable.name);
      else if (s.kind === "assign" || s.kind === "push" || s.kind === "put") add(s.variable);
      else if (s.kind === "if") {
        visit(s.yes);
        visit(s.no);
      } else if (s.kind === "loop") s.state.forEach(add);
    }
  };
  visit(statements);
  return [...changed.values()];
};

/** The least and the most a number written out, or chosen between numbers written out, can be. */
const rangeOf = (e: Expression): { least: number; most: number } | null => {
  if (e.kind === "int") return { least: e.value, most: e.value };
  if (e.kind !== "choose") return null;
  const yes = rangeOf(e.yes);
  const no = rangeOf(e.no);
  return yes === null || no === null ? null : { least: Math.min(yes.least, no.least), most: Math.max(yes.most, no.most) };
};

const leaves = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || s.kind === "throw" || s.kind === "break");

/** How far one turn can move `name`, or null when the body changes it in a way with no fixed step. */
const stepOf = (statements: Statement[], name: string): { least: number; most: number } | null => {
  let least = 0;
  let most = 0;
  for (const [i, s] of statements.entries()) {
    if (s.kind === "continue") return { least, most };
    if (s.kind === "push" && s.variable.name === name) {
      least += 1;
      most += 1;
    } else if (s.kind === "assign" && s.variable.name === name) {
      const value = s.value;
      if (value.kind !== "operation" || (value.operator !== "add" && value.operator !== "sub") || value.left.kind !== "variable" || value.left.name !== name) return null;
      const by = rangeOf(value.right);
      if (by === null) return null;
      least += value.operator === "add" ? by.least : -by.most;
      most += value.operator === "add" ? by.most : -by.least;
    } else if (s.kind === "if") {
      const rest = statements.slice(i + 1);
      const branches = [s.yes, s.no].filter((branch) => !leaves(branch)).map((branch) => stepOf([...branch, ...rest], name));
      if (branches.length === 0) return { least, most };
      if (branches.includes(null)) return null;
      const steps = branches.filter((step) => step !== null);
      return { least: least + Math.min(...steps.map((step) => step.least)), most: most + Math.max(...steps.map((step) => step.most)) };
    } else if (s.kind === "loop" && s.state.some((v) => v.name === name)) {
      const inner = stepOf(s.body, name);
      if (inner === null || inner.least !== 0 || inner.most !== 0) return null;
    }
  }
  return { least, most };
};

/** How far the counters and arrays in `state` move in a turn of `body`. */
export const growthOf = (state: Variable[], body: Statement[]): Growth[] =>
  state.flatMap((variable) => {
    const step = variable.type.kind === "int" || variable.type.kind === "list" ? stepOf(body, variable.name) : null;
    return step === null ? [] : [{ variable, ...step }];
  });

const isExpression = (part: unknown): part is Expression => typeof part === "object" && part !== null && "kind" in part;

/** The expressions directly inside `e`. */
export const partsOf = (e: Expression): Expression[] => {
  switch (e.kind) {
    case "record":
      return e.fields.map((field) => field.value);
    case "table":
      return [...(e.over === null ? [] : [e.over]), ...e.entries.flatMap((entry) => [entry.key, entry.value])];
    case "list":
      return e.items;
    case "call":
      return e.values;
    case "constant":
    case "variable":
    case "nothing":
      return [];
    default:
      return Object.entries(e).flatMap(([key, part]: [string, unknown]) => (key !== "type" && key !== "item" && key !== "hidden" && isExpression(part) ? [part] : []));
  }
};

/** The variables an expression reads, and whether it reads only the length of each. */
export const readsOf = (e: Expression): Array<{ name: string; length: boolean }> => {
  if (e.kind === "variable") return [{ name: e.name, length: false }];
  if (e.kind === "length" && e.of.kind === "variable") return [{ name: e.of.name, length: true }];
  return partsOf(e).flatMap(readsOf);
};

/** Whether `e` holds an expression of one of `kinds`. */
export const has = (e: Expression, kinds: ReadonlySet<Expression["kind"]>): boolean => kinds.has(e.kind) || partsOf(e).some((part) => has(part, kinds));

/** `e` with `change` applied to each expression directly inside it, except a callback's body when `outside` is set. */
export const mapParts = (e: Expression, change: (part: Expression) => Expression, outside = false): Expression => {
  if (e.kind === "constant" || e.kind === "nothing" || e.kind === "variable") return e;
  if (e.kind === "record") return { ...e, fields: e.fields.map((field) => ({ ...field, value: change(field.value) })) };
  if (e.kind === "table") return { ...e, over: e.over === null ? null : change(e.over), entries: e.entries.map((entry) => ({ key: change(entry.key), value: change(entry.value) })) };
  if (e.kind === "list") return { ...e, items: e.items.map(change) };
  if (e.kind === "call") return { ...e, values: e.values.map(change) };
  const kept = new Set(["type", "item", "hidden", ...(outside ? ["body"] : [])]);
  return Object.fromEntries(Object.entries(e).map(([key, part]: [string, unknown]) => [key, !kept.has(key) && isExpression(part) ? change(part) : part])) as unknown as Expression;
};

/** `e` with each variable of `values` replaced by its value. */
export const substitute = (e: Expression, values: Map<string, Expression>): Expression => (e.kind === "variable" ? (values.get(e.name) ?? e) : mapParts(e, (part) => substitute(part, values)));

/** Whether `statements` change how many items `name` has. */
export const mayThrowAway = (statements: Statement[], name: string): boolean =>
  statements.some((s) => ((s.kind === "push" || s.kind === "assign") && s.variable.name === name) || (s.kind === "if" && (mayThrowAway(s.yes, name) || mayThrowAway(s.no, name))) || (s.kind === "loop" && mayThrowAway(s.body, name)));

const always = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || s.kind === "throw" || s.kind === "break" || (s.kind === "if" && always(s.yes) && always(s.no)));

/**
 * The tests of `body` that end the loop when they are true. The loop still
 * runs, so each was false in every turn before; `counter` stands for the turn.
 */
export const passedBy = (body: Statement[], state: Variable[], counter: Variable): Expression[] => {
  const moving = new Set(state.map((v) => v.name));
  const local = new Map<string, Expression>();
  const unknown = new Set<string>();
  const passed: Expression[] = [];
  const calls: ReadonlySet<Expression["kind"]> = new Set(["call"]);
  const isKnown = (e: Expression): boolean => !has(e, calls) && readsOf(e).every((r) => !moving.has(r.name) && !unknown.has(r.name));
  for (const s of body) {
    if (s.kind === "assign" && s.declares) {
      const value = substitute(s.value, local);
      if (isKnown(value)) local.set(s.variable.name, value);
      else unknown.add(s.variable.name);
    } else if (s.kind === "if") {
      const test = substitute(s.test, local);
      if (mayContinue(s.yes) || mayContinue(s.no)) break;
      if (always(s.yes) && isKnown(test) && readsOf(test).some((r) => r.name === counter.name)) passed.push(test);
    } else if (s.kind === "continue") break;
  }
  return passed;
};

const mayContinue = (statements: Statement[]): boolean => statements.some((s) => s.kind === "continue" || (s.kind === "if" && (mayContinue(s.yes) || mayContinue(s.no))));

/** What shrinks in every turn of a loop that runs while `test` is true, when the test shows it. */
export const measureOf = (test: Expression): Expression => {
  if (test.kind === "and") {
    const left = measureOf(test.left);
    return left.kind === "int" ? measureOf(test.right) : left;
  }
  if (test.kind === "compare" && test.operator !== "===" && test.operator !== "!==") {
    const up = test.operator === "<" || test.operator === "<=";
    const gap: Expression = { kind: "operation", operator: "sub", at: 0, left: up ? test.right : test.left, right: up ? test.left : test.right };
    return test.operator === "<=" || test.operator === ">=" ? { kind: "operation", operator: "add", at: 0, left: gap, right: { kind: "int", value: 1 } } : gap;
  }
  if (test.kind === "compare" && test.operator === "!==" && test.right.kind === "int" && test.right.value === 0) return test.left;
  return { kind: "int", value: 0 };
};

/** What shrinks in every turn of a loop that ends by a test in `body`, when that test shows it. */
export const measureOfExit = (body: Statement[]): Expression => {
  for (const s of body) {
    if (s.kind === "assign" && s.declares) continue;
    if (s.kind !== "if" || !always(s.yes)) break;
    const measure = measureOf(opposite(s.test));
    if (measure.kind !== "int") return measure;
  }
  return { kind: "int", value: 0 };
};

const OPPOSITE = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "===": "!==", "!==": "===" } as const;

const opposite = (test: Expression): Expression => {
  if (test.kind === "or" || test.kind === "and") return { kind: test.kind === "or" ? "and" : "or", left: opposite(test.left), right: opposite(test.right) };
  if (test.kind === "not") return test.value;
  return test.kind === "compare" ? { ...test, operator: OPPOSITE[test.operator] } : { kind: "not", value: test };
};
