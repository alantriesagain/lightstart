/**
 * @file Reads a TypeScript expression into the internal form. A function's
 * code and a rule read the same way, except that only a rule can quantify over
 * an array or add one up. Anything else is refused, never guessed.
 */

import ts from "typescript";
import type { Comparison, Expression, Operator, Type } from "../form.ts";

/** A part of the source the tool does not read, and why. */
export class Refusal extends Error {
  readonly node: ts.Node;
  constructor(node: ts.Node, reason: string) {
    super(reason);
    this.node = node;
  }
}

/** What an expression is read against. */
export interface Reading {
  rule: boolean;
  /** What a name stands for, or undefined when nothing in reach has it. */
  lookup: (name: string) => Expression | undefined;
  /** The place of `node`, for the report. */
  place: (node: ts.Node) => number;
  /** Reads a call to something other than the built-in functions. */
  call?: (node: ts.CallExpression, name: string, reading: Reading) => Expression | undefined;
  /** A name Lean can use for a variable a rule introduces. */
  name: (source: string) => string;
  /** The library functions this file imports, by the name it gives them. */
  imports: Map<string, string>;
}

const OPERATORS = new Map<ts.SyntaxKind, Operator>([
  [ts.SyntaxKind.PlusToken, "add"],
  [ts.SyntaxKind.MinusToken, "sub"],
  [ts.SyntaxKind.AsteriskToken, "mul"],
  [ts.SyntaxKind.PercentToken, "rem"],
]);

const COMPARISONS = new Map<ts.SyntaxKind, Comparison>([
  [ts.SyntaxKind.LessThanToken, "<"],
  [ts.SyntaxKind.LessThanEqualsToken, "<="],
  [ts.SyntaxKind.GreaterThanToken, ">"],
  [ts.SyntaxKind.GreaterThanEqualsToken, ">="],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, "==="],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, "!=="],
]);

const WORDS: Record<Type, string> = { int: "a whole number", bool: "true or false", ints: "an array of whole numbers", bools: "an array of booleans" };

/** The type of an expression. */
export const typeOf = (e: Expression): Type => {
  switch (e.kind) {
    case "variable":
    case "item":
    case "choose":
    case "list":
      return e.type;
    case "int":
    case "operation":
    case "negate":
    case "absolute":
    case "least":
    case "greatest":
    case "length":
    case "sum":
      return "int";
    default:
      return "bool";
  }
};

/** The type of an array's items. */
export const itemOf = (type: Type): Type => (type === "ints" ? "int" : "bool");

/** `value`, once its type is `type`. */
export const expectType = (value: Expression, type: Type, node: ts.Node): Expression => {
  if (typeOf(value) !== type) throw new Refusal(node, `this must be ${WORDS[type]}, and it is ${WORDS[typeOf(value)]}`);
  return value;
};

/** `node` without the parentheses around it. */
export const bare = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? bare(node.expression) : node);

const memberOf = (node: ts.Expression): { object: ts.Expression; name: string } | null =>
  ts.isPropertyAccessExpression(node) && node.questionDotToken === undefined ? { object: node.expression, name: node.name.text } : null;

const isMath = (node: ts.Expression, name: string, reading: Reading): boolean => {
  const member = memberOf(node);
  return member !== null && member.name === name && ts.isIdentifier(member.object) && member.object.text === "Math" && reading.lookup("Math") === undefined;
};

const argumentsOf = (node: ts.CallExpression, count: number): ts.Expression[] => {
  if (node.arguments.length !== count || node.arguments.some(ts.isSpreadElement)) throw new Refusal(node, `this call needs ${String(count)} argument${count === 1 ? "" : "s"}`);
  return [...node.arguments];
};

const readArray = (node: ts.Expression, reading: Reading): Expression => {
  const array = readExpression(node, reading);
  const type = typeOf(array);
  if (type !== "ints" && type !== "bools") throw new Refusal(node, `this must be an array, and it is ${WORDS[type]}`);
  return array;
};

const readInt = (node: ts.Expression, reading: Reading): Expression => expectType(readExpression(node, reading), "int", node);
const readBool = (node: ts.Expression, reading: Reading): Expression => expectType(readExpression(node, reading), "bool", node);

const readQuantifier = (kind: "every" | "some", node: ts.CallExpression, object: ts.Expression, reading: Reading): Expression => {
  const array = readArray(object, reading);
  const [test] = argumentsOf(node, 1);
  if (test === undefined) throw new Refusal(node, "this call needs a function");
  const itemType = itemOf(typeOf(array));
  if (ts.isIdentifier(test) && reading.call !== undefined) {
    const item = reading.name("item");
    const argument: Expression = { kind: "variable", name: item, type: itemType };
    const call = ts.factory.createCallExpression(test, undefined, [ts.factory.createIdentifier("item")]);
    const body = reading.call(call, test.text, { ...reading, lookup: (name) => (name === "item" ? argument : reading.lookup(name)) });
    if (body === undefined) throw new Refusal(test, `\`${test.text}\` is not a function this file defines`);
    return { kind, array, item, itemType, body: expectType(body, "bool", test) };
  }
  if (!ts.isArrowFunction(test) || ts.isBlock(test.body) || test.parameters.length !== 1) throw new Refusal(test, `\`${kind}\` takes a function such as (item) => item > 0`);
  const parameter = test.parameters[0]?.name;
  if (parameter === undefined || !ts.isIdentifier(parameter)) throw new Refusal(test, "the function's parameter must be a plain name");
  const item = reading.name(parameter.text);
  const argument: Expression = { kind: "variable", name: item, type: itemType };
  const body = readBool(test.body, { ...reading, lookup: (name) => (name === parameter.text ? argument : reading.lookup(name)) });
  return { kind, array, item, itemType, body };
};

const readCall = (node: ts.CallExpression, reading: Reading): Expression => {
  if (node.questionDotToken !== undefined) throw new Refusal(node, "`?.` is not supported");
  const callee = bare(node.expression);
  const library = ts.isIdentifier(callee) && reading.lookup(callee.text) === undefined ? reading.imports.get(callee.text) : undefined;
  if (isMath(callee, "floor", reading)) {
    const [value] = argumentsOf(node, 1);
    const quotient = value === undefined ? undefined : bare(value);
    if (quotient === undefined || !ts.isBinaryExpression(quotient) || quotient.operatorToken.kind !== ts.SyntaxKind.SlashToken) throw new Refusal(node, "`Math.floor` is supported only around a division, as in Math.floor(a / b)");
    return { kind: "operation", operator: "idiv", at: reading.place(node), left: readInt(quotient.left, reading), right: readInt(quotient.right, reading) };
  }
  if (library === "idiv") {
    const [left, right] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    return { kind: "operation", operator: "idiv", at: reading.place(node), left: readInt(left, reading), right: readInt(right, reading) };
  }
  for (const [name, kind] of [["min", "least"], ["max", "greatest"]] as const) {
    if (library !== name && !isMath(callee, name, reading)) continue;
    const [left, right] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    return { kind, left: readInt(left, reading), right: readInt(right, reading) };
  }
  if (isMath(callee, "abs", reading)) {
    const [value] = argumentsOf(node, 1) as [ts.Expression];
    return { kind: "absolute", value: readInt(value, reading) };
  }
  if (library === "sum") {
    if (!reading.rule) throw new Refusal(node, "`sum` is for theorems and invariants; use a loop in a proven function");
    const [value] = argumentsOf(node, 1) as [ts.Expression];
    return { kind: "sum", array: expectType(readExpression(value, reading), "ints", value) };
  }
  const member = memberOf(callee);
  if (member !== null && reading.rule) {
    if (member.name === "every" || member.name === "some") return readQuantifier(member.name, node, member.object, reading);
    if (member.name === "includes") {
      const array = readArray(member.object, reading);
      const [value] = argumentsOf(node, 1) as [ts.Expression];
      return { kind: "includes", array, value: expectType(readExpression(value, reading), itemOf(typeOf(array)), value) };
    }
  }
  if (ts.isIdentifier(callee)) {
    const result = reading.call?.(node, callee.text, reading);
    if (result !== undefined) return result;
    throw new Refusal(node, `calling \`${callee.text}\` is not supported yet`);
  }
  throw new Refusal(node, member === null ? "this call is not supported" : `\`.${member.name}()\` is not supported here`);
};

const readBinary = (node: ts.BinaryExpression, reading: Reading): Expression => {
  const token = node.operatorToken.kind;
  const operator = OPERATORS.get(token);
  if (operator !== undefined) return { kind: "operation", operator, at: reading.place(node), left: readInt(node.left, reading), right: readInt(node.right, reading) };
  if (token === ts.SyntaxKind.AmpersandAmpersandToken || token === ts.SyntaxKind.BarBarToken) return { kind: token === ts.SyntaxKind.BarBarToken ? "or" : "and", left: readBool(node.left, reading), right: readBool(node.right, reading) };
  const comparison = COMPARISONS.get(token);
  if (comparison !== undefined) {
    const left = readExpression(node.left, reading);
    if (typeOf(left) === "bool" && (comparison === "===" || comparison === "!==")) {
      const same: Expression = { kind: "same", left, right: readBool(node.right, reading) };
      return comparison === "===" ? same : { kind: "not", value: same };
    }
    return { kind: "compare", operator: comparison, left: expectType(left, "int", node.left), right: readInt(node.right, reading) };
  }
  if (token === ts.SyntaxKind.SlashToken) throw new Refusal(node, "`/` can give a decimal; use Math.floor(a / b)");
  if (token === ts.SyntaxKind.EqualsEqualsToken || token === ts.SyntaxKind.ExclamationEqualsToken) throw new Refusal(node, "use `===` or `!==`");
  if (token === ts.SyntaxKind.EqualsToken) throw new Refusal(node, "an assignment must be a statement of its own");
  throw new Refusal(node, `\`${node.operatorToken.getText()}\` is not supported`);
};

/** Reads `node`, or throws a `Refusal` naming the part it cannot read. */
export const readExpression = (node: ts.Expression, reading: Reading): Expression => {
  if (ts.isParenthesizedExpression(node)) return readExpression(node.expression, reading);
  if (ts.isNumericLiteral(node)) {
    const value = Number(node.text);
    if (!Number.isSafeInteger(value)) throw new Refusal(node, "this number is not a whole number JavaScript represents exactly");
    return { kind: "int", value };
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { kind: "bool", value: true };
  if (node.kind === ts.SyntaxKind.FalseKeyword) return { kind: "bool", value: false };
  if (ts.isIdentifier(node)) {
    const value = reading.lookup(node.text);
    if (value === undefined) throw new Refusal(node, `\`${node.text}\` is not a variable this can use`);
    return value;
  }
  if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.ExclamationToken) return { kind: "not", value: readBool(node.operand, reading) };
    if (node.operator === ts.SyntaxKind.MinusToken) {
      const value = readInt(node.operand, reading);
      return value.kind === "int" ? { kind: "int", value: 0 - value.value } : { kind: "negate", value };
    }
    if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) throw new Refusal(node, "`++` and `--` must be statements of their own");
    throw new Refusal(node, "this operator is not supported");
  }
  if (ts.isPostfixUnaryExpression(node)) throw new Refusal(node, "`++` and `--` must be statements of their own");
  if (ts.isBinaryExpression(node)) return readBinary(node, reading);
  if (ts.isConditionalExpression(node)) {
    const test = readBool(node.condition, reading);
    const yes = readExpression(node.whenTrue, reading);
    return { kind: "choose", test, yes, no: expectType(readExpression(node.whenFalse, reading), typeOf(yes), node.whenFalse), type: typeOf(yes) };
  }
  if (ts.isNonNullExpression(node)) {
    if (!ts.isElementAccessExpression(bare(node.expression))) throw new Refusal(node, "`!` is supported only after an array read, which is proven to be inside the array");
    return readExpression(node.expression, reading);
  }
  if (ts.isElementAccessExpression(node)) {
    if (node.questionDotToken !== undefined) throw new Refusal(node, "`?.` is not supported");
    const array = readArray(node.expression, reading);
    return { kind: "item", at: reading.place(node), array, index: readInt(node.argumentExpression, reading), type: itemOf(typeOf(array)) };
  }
  if (ts.isPropertyAccessExpression(node)) {
    if (node.name.text !== "length" || node.questionDotToken !== undefined) throw new Refusal(node, `\`.${node.name.text}\` is not supported`);
    return { kind: "length", at: reading.place(node), array: readArray(node.expression, reading) };
  }
  if (ts.isCallExpression(node)) return readCall(node, reading);
  if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) throw new Refusal(node, "a cast is not checked by TypeScript, so it cannot be proven");
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) throw new Refusal(node, "strings are not supported yet");
  if (ts.isArrayLiteralExpression(node)) throw new Refusal(node, "an array can be created only where a variable is declared or returned");
  if (ts.isAwaitExpression(node)) throw new Refusal(node, "`await` is not supported");
  if (node.kind === ts.SyntaxKind.ThisKeyword) throw new Refusal(node, "`this` is not supported");
  throw new Refusal(node, "this expression is not supported");
};
