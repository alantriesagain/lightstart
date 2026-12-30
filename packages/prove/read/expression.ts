/**
 * @file Reads a TypeScript expression into the internal form. A function's
 * code and a rule read the same way, except that only a rule can use the
 * library's `sum`, `same`, `codes` and `throws`. Anything else is refused,
 * never guessed.
 *
 * TypeScript's narrowing is not trusted. A value that may be missing keeps
 * that type everywhere, and each place that needs it present becomes something
 * to prove.
 */

import ts from "typescript";
import { ANY, BOOL, INT, NEVER, TEXT } from "../form.ts";
import type { BitOperator, Comparison, Expression, Field, Hidden, Operator, Type, TypeOf, Variable, Value } from "../form.ts";
import { Refusal } from "./project.ts";
import type { Parsed, Project } from "./project.ts";
import { readType } from "./type.ts";
import { describe, isList, isPlain, join, maybe, present, shapeOf, typeOf } from "./types.ts";

/** What an expression is read against. */
export interface Reading {
  rule: boolean;
  project: Project;
  parsed: Parsed;
  /** What a name stands for, or undefined when nothing in reach has it. */
  lookup: (name: string) => Expression | undefined;
  /** The place of `node`, for the report. */
  place: (node: ts.Node) => number;
  /** A name Lean can use for a variable a callback introduces. */
  name: (source: string) => string;
  /** The top-level constant `name`, or undefined when there is none. */
  constant: (name: string, node: ts.Node) => Expression | undefined;
  /** Reads a call to a function of the source, or answers undefined when there is none. */
  call: (node: ts.CallExpression, name: string, reading: Reading) => Expression | undefined;
  /** Writes out a function of the source where it is called, as a callback needs. */
  inline: (node: ts.Node, name: string, values: Expression[], reading: Reading) => Expression | undefined;
  /** Whether the expression is inside a callback, where a call is written out. */
  inside: boolean;
  /** A function of JavaScript that a proof knows only by its type. */
  hide: (source: string, run: Hidden["run"]) => Hidden;
  /** Parts already read, such as what comes before a `?.`. */
  known: Map<ts.Node, Expression>;
}

const OPERATORS = new Map<ts.SyntaxKind, Operator>([
  [ts.SyntaxKind.MinusToken, "sub"],
  [ts.SyntaxKind.AsteriskToken, "mul"],
  [ts.SyntaxKind.PercentToken, "rem"],
]);

/** The operators on 32-bit numbers. */
export const BITS = new Map<ts.SyntaxKind, BitOperator>([
  [ts.SyntaxKind.AmpersandToken, "bitand"],
  [ts.SyntaxKind.BarToken, "bitor"],
  [ts.SyntaxKind.CaretToken, "bitxor"],
  [ts.SyntaxKind.LessThanLessThanToken, "shl"],
  [ts.SyntaxKind.GreaterThanGreaterThanToken, "shr"],
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, "ushr"],
]);

const COMPARISONS = new Map<ts.SyntaxKind, Comparison>([
  [ts.SyntaxKind.LessThanToken, "<"],
  [ts.SyntaxKind.LessThanEqualsToken, "<="],
  [ts.SyntaxKind.GreaterThanToken, ">"],
  [ts.SyntaxKind.GreaterThanEqualsToken, ">="],
]);

/** `node` without the parentheses around it. */
export const bare = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) ? bare(node.expression) : node);

const NULL: Expression = { kind: "nothing", value: "null", type: maybe(NEVER, { null: true }) };
const UNDEFINED: Expression = { kind: "nothing", value: "undefined", type: maybe(NEVER, { undefined: true }) };
const TRUE: Expression = { kind: "bool", value: true };
const FALSE: Expression = { kind: "bool", value: false };

const word = (value: string): Expression => ({ kind: "text", value });
const not = (value: Expression): Expression => (value.kind === "bool" ? { kind: "bool", value: !value.value } : { kind: "not", value });
const missing = (value: Expression, which: "null" | "undefined" | "either"): Expression => {
  const type = typeOf(value);
  return type.kind === "maybe" || type.kind === "any" ? { kind: "missing", value, which } : FALSE;
};

/** Whether every value of `from` is a value of `to` once written another way, with nothing to prove. */
const converts = (from: Type, to: Type): boolean => {
  if (shapeOf(from) === shapeOf(to) || from.kind === "never") return true;
  if (to.kind === "any") return isPlain(from);
  if (to.kind === "maybe") return converts(present(from), to.of);
  if (from.kind === "list" && to.kind === "list") return from.typed === to.typed && converts(from.item, to.item);
  if (from.kind === "table" && to.kind === "table") return converts(from.item, to.item);
  if (from.kind !== "record" || to.kind !== "record" || from.tuple !== to.tuple || (from.tuple && from.fields.length !== to.fields.length) || to.closed.size > 0) return false;
  return to.fields.every((field) => {
    const own = from.fields.find((f) => f.name === field.name);
    return own === undefined ? !from.closed.has(field.name) && field.type.kind === "maybe" && field.type.undefined : converts(own.type, field.type);
  });
};

/** `value` as a value of `type`: written another way where nothing can go wrong, and with something to prove where it can. */
export const coerce = (value: Expression, type: Type, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const from = typeOf(value);
  const refuse = (): never => {
    throw new Refusal(node, `this must be ${describe(type)}, and it is ${describe(from)}`);
  };
  if (shapeOf(from) === shapeOf(type) && (value.kind === "text" || value.kind === "int")) return value;
  if (shapeOf(from) === shapeOf(type)) return JSON.stringify(from) === JSON.stringify(type) ? value : { kind: "as", value, type };
  if (value.kind === "choose") return { ...value, yes: coerce(value.yes, type, node, reading), no: coerce(value.no, type, node, reading), type };
  if (type.kind === "maybe") {
    if (value.kind === "nothing") return { ...value, type };
    if (from.kind === "maybe") return converts(from, type) ? { kind: "convert", value, type } : refuse();
    if (from.kind === "any") return refuse();
    return { kind: "wrap", value: coerce(value, type.of, node, reading), type };
  }
  if (from.kind === "maybe" && type.kind !== "any") {
    if (from.of.kind === "never") return refuse();
    if (!converts(from.of, type) && from.of.kind !== "any") return refuse();
    return coerce(unwrap(value, node, reading), type, node, reading);
  }
  if (from.kind === "any" && isPlain(type) && type.kind !== "never") return { kind: "unwrap", at: reading.place(node), value, type };
  if (value.kind === "list" && type.kind === "list") return { ...value, items: value.items.map((item) => coerce(item, type.item, node, reading)), type };
  if (value.kind === "record" && type.kind === "record" && !type.tuple) return completed(value.fields, type, node, reading);
  if (converts(from, type)) return { kind: "convert", value, type };
  return refuse();
};

/** What `value` holds, once it is known to be there. */
export const unwrap = (value: Expression, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const type = typeOf(value);
  if (type.kind !== "maybe") return value;
  if (value.kind === "wrap") return value.value;
  const at = reading.place(node);
  if (value.kind === "peek" && !value.back && typeOf(value.of).kind === "text") return { kind: "letter", at, of: value.of, index: value.index };
  if (value.kind === "peek" && !value.back && type.of.kind !== "maybe") {
    const list = typeOf(value.of);
    if (isList(list) && list.item.kind !== "maybe") return { kind: "item", at, of: value.of, index: value.index, type: list.item };
  }
  return { kind: "unwrap", at, value, type: type.of };
};

/** An object of `type` made of `fields`, with the ones left out as undefined. */
const completed = (fields: Array<{ name: string; value: Expression }>, type: TypeOf<"record">, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const extra = fields.find((field) => !type.fields.some((own) => own.name === field.name));
  if (extra !== undefined) throw new Refusal(node, type.closed.has(extra.name) ? `\`${extra.name}\` cannot be read: ${type.closed.get(extra.name) ?? ""}` : `${describe(type)} has no \`${extra.name}\``);
  const given = fields.map((field) => ({ name: field.name, value: coerce(field.value, type.fields.find((own) => own.name === field.name)?.type ?? NEVER, node, reading) }));
  const absent = type.fields.flatMap((own) => {
    if (fields.some((field) => field.name === own.name)) return [];
    if (own.type.kind !== "maybe" || !own.type.undefined) throw new Refusal(node, `this object needs \`${own.name}\``);
    return [{ name: own.name, value: { kind: "nothing", value: "undefined", type: own.type } satisfies Expression }];
  });
  return { kind: "record", fields: [...given, ...absent], type };
};

/** `value` as a test: what `if (value)` asks. */
export const truthOf = (value: Expression, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const type = typeOf(value);
  switch (type.kind) {
    case "bool":
      return value;
    case "text":
      return not({ kind: "same", left: value, right: word("") });
    case "int":
      return { kind: "compare", operator: "!==", left: value, right: { kind: "int", value: 0 } };
    case "maybe": {
      const there = not(missing(value, "either"));
      return type.of.kind === "never" ? FALSE : isPlain(type.of) ? { kind: "and", left: there, right: truthOf(unwrap(value, node, reading), node, reading) } : there;
    }
    case "any":
      return { kind: "typeof", value, word: "true" };
    default:
      return TRUE;
  }
};

/** Reads `node` as a test. */
export const readTest = (node: ts.Expression, reading: Reading): Expression => {
  const inner = bare(node);
  if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.ExclamationToken) return not(readTest(inner.operand, reading));
  if (ts.isBinaryExpression(inner) && (inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || inner.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return { kind: inner.operatorToken.kind === ts.SyntaxKind.BarBarToken ? "or" : "and", left: readTest(inner.left, reading), right: readTest(inner.right, reading) };
  return truthOf(readExpression(inner, reading), node, reading);
};

const readInt = (node: ts.Expression, reading: Reading): Expression => readExpression(node, reading, INT);

const memberOf = (node: ts.Expression): { object: ts.Expression; name: string } | null => (ts.isPropertyAccessExpression(node) ? { object: node.expression, name: node.name.text } : null);

/** Whether `node` is the member `name` of JavaScript's own `object`. */
const isGlobal = (node: ts.Expression, object: string, name: string, reading: Reading): boolean => {
  const member = memberOf(node);
  return member !== null && member.name === name && ts.isIdentifier(member.object) && member.object.text === object && reading.lookup(object) === undefined;
};

const argumentsOf = (node: ts.CallExpression, least: number, most = least): ts.Expression[] => {
  if (node.arguments.length < least || node.arguments.length > most || node.arguments.some(ts.isSpreadElement)) throw new Refusal(node, `this call needs ${String(least)}${most === least ? "" : ` to ${String(most)}`} argument${most === 1 ? "" : "s"}`);
  return [...node.arguments];
};

/** A callback's body, or a function's, as one expression: constants, tests that return, and a last return. */
export const readSteps = (statements: readonly ts.Statement[], reading: Reading, want: Type | null, node: ts.Node): Expression => {
  const [first, ...rest] = statements;
  if (first === undefined) throw new Refusal(node, "this function can end without returning a value");
  if (ts.isReturnStatement(first) && first.expression !== undefined) return readExpression(first.expression, reading, want);
  if (ts.isVariableStatement(first) && (first.declarationList.flags & ts.NodeFlags.Const) !== 0) {
    const known = new Map<string, Expression>();
    const inner: Reading = { ...reading, lookup: (name) => known.get(name) ?? reading.lookup(name) };
    for (const declaration of first.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) throw new Refusal(declaration, "a constant must be a plain name with a value here");
      known.set(declaration.name.text, readExpression(declaration.initializer, inner, declaration.type === undefined ? null : readType(declaration.type, declaration, { project: reading.project, parsed: reading.parsed, whole: false })));
    }
    return readSteps(rest, inner, want, node);
  }
  if (ts.isIfStatement(first)) {
    const branch = (statement: ts.Statement): readonly ts.Statement[] => (ts.isBlock(statement) ? statement.statements : [statement]);
    const test = readTest(first.expression, reading);
    const yes = readSteps(branch(first.thenStatement), reading, want, first.thenStatement);
    return choose(test, yes, readSteps(first.elseStatement === undefined ? rest : [...branch(first.elseStatement), ...rest], reading, want, node), node, reading);
  }
  throw new Refusal(first, "a callback can hold only constants, tests and returns");
};

const choose = (test: Expression, yes: Expression, no: Expression, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const type = join(typeOf(yes), typeOf(no));
  if (type === null) throw new Refusal(node, `this can be ${describe(typeOf(yes))} or ${describe(typeOf(no))}, and the tool needs one type`);
  return { kind: "choose", test, yes: coerce(yes, type, node, reading), no: coerce(no, type, node, reading), type };
};

/** Reads the function given to `every`, `map` and the like. */
const readCallback = (method: string, node: ts.CallExpression, item: Type, reading: Reading, want: Type | null, test: boolean): { item: Variable; body: Expression } => {
  const [given] = argumentsOf(node, 1);
  const callback = given === undefined ? node : bare(given);
  const name = ts.isArrowFunction(callback) && callback.parameters[0] !== undefined && ts.isIdentifier(callback.parameters[0].name) ? callback.parameters[0].name.text : "item";
  const variable: Variable = { name: reading.name(name), source: name, type: item };
  const value: Expression = { kind: "variable", name: variable.name, type: item };
  if (ts.isIdentifier(callback)) {
    const body = callback.text === "Boolean" && reading.lookup("Boolean") === undefined ? value : reading.inline(callback, callback.text, [value], { ...reading, inside: true });
    if (body === undefined) throw new Refusal(callback, `\`${callback.text}\` is not a function this file defines`);
    return { item: variable, body: test ? truthOf(body, callback, reading) : want === null ? body : coerce(body, want, callback, reading) };
  }
  if (!ts.isArrowFunction(callback) || callback.parameters.length > 1) throw new Refusal(callback, `\`${method}\` takes a function of one value, such as (item) => item > 0`);
  if (callback.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true) throw new Refusal(callback, "an `async` function is not supported");
  const parameter = callback.parameters[0]?.name;
  const known = new Map<string, Expression>();
  if (parameter !== undefined && ts.isIdentifier(parameter)) known.set(parameter.text, value);
  else if (parameter !== undefined) for (const { name: own, value: part } of unpack(parameter, value, reading)) known.set(own, part);
  const inner: Reading = { ...reading, inside: true, lookup: (source) => known.get(source) ?? reading.lookup(source) };
  if (ts.isBlock(callback.body)) {
    const body = readSteps(callback.body.statements, inner, test ? null : want, callback);
    return { item: variable, body: test ? truthOf(body, callback, reading) : body };
  }
  return { item: variable, body: test ? readTest(callback.body, inner) : readExpression(callback.body, inner, want) };
};

/** The names a pattern such as `{ id, name }` gives, and what each stands for. */
export const unpack = (pattern: ts.BindingPattern, value: Expression, reading: Reading): Array<{ name: string; node: ts.Identifier; value: Expression }> =>
  pattern.elements.flatMap((element, i): Array<{ name: string; node: ts.Identifier; value: Expression }> => {
    if (ts.isOmittedExpression(element)) return [];
    if (element.dotDotDotToken !== undefined) throw new Refusal(element, "`...` in a pattern is not supported yet");
    const source = unwrap(value, pattern, reading);
    let part: Expression;
    if (ts.isObjectBindingPattern(pattern)) {
      const key = element.propertyName ?? element.name;
      if (!ts.isIdentifier(key) && !ts.isStringLiteral(key)) throw new Refusal(element, "this pattern is not supported yet");
      part = fieldOf(source, key.text, element, reading);
    } else {
      const type = typeOf(source);
      part = type.kind === "record" && type.tuple ? fieldOf(source, String(i), element, reading) : peek(source, { kind: "int", value: i }, element, false);
    }
    const type = typeOf(part);
    if (element.initializer !== undefined && type.kind === "maybe" && type.undefined) {
      const own = type.null ? { ...type, undefined: false } : type.of;
      const filled = readExpression(element.initializer, reading, own);
      part = { kind: "choose", test: missing(part, "undefined"), yes: filled, no: coerce(part, own, element, reading), type: own };
    }
    return ts.isIdentifier(element.name) ? [{ name: element.name.text, node: element.name, value: part }] : unpack(element.name, part, reading);
  });

/** `of.name` */
export const fieldOf = (of: Expression, name: string, node: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const source = unwrap(of, node, reading);
  const type = typeOf(source);
  if (type.kind === "table") return entry(source, word(name), node, reading, false);
  if (type.kind !== "record") throw new Refusal(node, `\`.${name}\` is not supported here`);
  const field = type.fields.find((own) => own.name === name);
  if (field === undefined) throw new Refusal(node, type.closed.has(name) ? `\`.${name}\` cannot be read: ${type.closed.get(name) ?? ""}` : `${describe(type)} has no \`${name}\``);
  if (source.kind === "record") {
    const own = source.fields.find((f) => f.name === name);
    if (own !== undefined && source.fields.length === 1) return own.value;
  }
  if (source.kind === "constant" && !type.tuple && !(source.constant.value instanceof Map)) {
    const value = (source.constant.value as Record<string, Value>)[name];
    if (typeof value === "bigint") return { kind: "int", value: Number(value) };
    if (typeof value === "string") return word(value);
    if (typeof value === "boolean") return { kind: "bool", value };
  }
  return { kind: "field", of: source, name, type: field.type };
};

const entry = (of: Expression, key: Expression, node: ts.Node, reading: Pick<Reading, "place">, own: boolean): Expression => {
  const type = typeOf(of);
  if (type.kind !== "table") throw new Refusal(node, `this must be an object with any keys, and it is ${describe(type)}`);
  return { kind: "entry", at: reading.place(node), of, key, own, type: type.item.kind === "any" ? ANY : maybe(type.item, { undefined: true }) };
};

const peek = (of: Expression, index: Expression, node: ts.Node, back: boolean): Expression => {
  const type = typeOf(of);
  if (type.kind !== "list" && type.kind !== "text") throw new Refusal(node, `this must be an array, and it is ${describe(type)}`);
  const item = type.kind === "text" ? TEXT : type.item;
  return { kind: "peek", of, index, back, type: maybe(item, { undefined: true }) };
};

/** Reads `of[key]`. */
const readElement = (node: ts.ElementAccessExpression, reading: Reading): Expression => {
  const of = unwrap(readExpression(node.expression, reading), node.expression, reading);
  const type = typeOf(of);
  const key = bare(node.argumentExpression);
  if (type.kind === "table") return entry(of, readExpression(key, reading, TEXT), node, reading, false);
  if (type.kind !== "record") return peek(of, readInt(key, reading), node, false);
  if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) return fieldOf(of, key.text, node, reading);
  const index = readExpression(key, reading);
  const words = typeOf(unwrap(index, key, reading));
  if (type.tuple || (words.kind !== "text" && words.kind !== "int") || words.values === null || words.values.length === 0) throw new Refusal(node, "this key can be any one, so what it reads is not known");
  const plain = unwrap(index, key, reading);
  const sure: Expression = { kind: "cast", at: reading.place(key), value: plain, type: words };
  const [last, ...others] = [...words.values].reverse();
  const literal = (own: string | number): Expression => (typeof own === "number" ? { kind: "int", value: own } : word(own));
  return others.reduce<Expression>((rest, own, i) => choose({ kind: "same", left: i === others.length - 1 ? sure : plain, right: literal(own) }, fieldOf(of, String(own), node, reading), rest, node, reading), fieldOf(of, String(last ?? ""), node, reading));
};

const TYPEOF: Partial<Record<Type["kind"], string>> = { int: "number", bool: "boolean", text: "string", list: "object", record: "object", table: "object" };

/** `typeof value === name` */
const isTypeof = (value: Expression, name: string): Expression => {
  const type = typeOf(value);
  if (type.kind === "any") return { kind: "typeof", value, word: name };
  if (type.kind !== "maybe") return { kind: "bool", value: TYPEOF[type.kind] === name };
  if (name === "undefined") return missing(value, "undefined");
  const there: Expression = TYPEOF[type.of.kind] === name ? not(missing(value, "either")) : FALSE;
  return name === "object" ? { kind: "or", left: missing(value, "null"), right: there } : there;
};

const isNothing = (node: ts.Expression, reading: Reading): "null" | "undefined" | null => (node.kind === ts.SyntaxKind.NullKeyword ? "null" : ts.isIdentifier(node) && node.text === "undefined" && reading.lookup("undefined") === undefined ? "undefined" : null);

/** Reads `left === right`. */
const readSame = (node: ts.BinaryExpression, reading: Reading, loose: boolean): Expression => {
  const sides = [bare(node.left), bare(node.right)] as const;
  for (const [side, other] of [sides, [sides[1], sides[0]] as const]) {
    const nothing = isNothing(side, reading);
    if (nothing !== null) return missing(readExpression(other, reading), loose ? "either" : nothing);
    if (ts.isTypeOfExpression(side) && ts.isStringLiteralLike(other)) return isTypeof(readExpression(side.expression, reading), other.text);
  }
  if (loose) throw new Refusal(node, "use `===` or `!==`");
  const left = readExpression(node.left, reading);
  const right = readExpression(node.right, reading);
  return sameOf(left, right, node, reading, false);
};

const sameOf = (left: Expression, right: Expression, node: ts.Node, reading: Pick<Reading, "place">, deep: boolean): Expression => {
  const type = join(typeOf(left), typeOf(right));
  if (type === null) throw new Refusal(node, `this compares ${describe(typeOf(left))} with ${describe(typeOf(right))}`);
  const plainSide = isPlain(typeOf(left)) || isPlain(typeOf(right));
  if (!deep && !(type.kind === "any" ? plainSide : isPlain(type))) throw new Refusal(node, "`===` on objects and arrays asks whether they are the same object, which is not supported");
  if (type.kind === "any" && !plainSide) throw new Refusal(node, "two unknown values cannot be compared");
  const a = coerce(left, type, node, reading);
  const b = coerce(right, type, node, reading);
  return type.kind === "int" ? { kind: "compare", operator: "===", left: a, right: b } : { kind: "same", left: a, right: b };
};

const pieces = (parts: Expression[], type: Type): Expression => parts.reduce((left, right) => (left.kind === "text" && right.kind === "text" ? word(left.value + right.value) : left.kind === "text" && left.value === "" ? right : right.kind === "text" && right.value === "" ? left : { kind: "concat", left, right, type }));

/** `value` as a template or `String(value)` writes it. */
const shown = (value: Expression, node: ts.Node): Expression => {
  const type = typeOf(value);
  if (type.kind === "text") return value;
  if (type.kind === "int") return value.kind === "int" ? word(String(value.value)) : { kind: "show", value };
  if (type.kind === "bool") return { kind: "choose", test: value, yes: word("true"), no: word("false"), type: TEXT };
  throw new Refusal(node, `${describe(type)} cannot be written as text here`);
};

const HIDDEN: Record<string, (value: string) => string> = {
  trim: (value) => value.trim(),
  trimStart: (value) => value.trimStart(),
  trimEnd: (value) => value.trimEnd(),
  toLowerCase: (value) => value.toLowerCase(),
  toUpperCase: (value) => value.toUpperCase(),
  normalize: (value) => value.normalize(),
};

const hidden = (source: string, run: Hidden["run"], value: Expression, type: Type, reading: Reading): Expression => ({ kind: "hidden", hidden: reading.hide(source, run), value, type });

const readPattern = (node: ts.Expression): RegExp => {
  const text = node.getText();
  const end = text.lastIndexOf("/");
  return new RegExp(text.slice(1, end), text.slice(end + 1));
};

/** Where a slice of `of` ends: for undefined, as when it is left out, at the end of `of`. */
const readEnd = (node: ts.Expression, of: Expression, reading: Reading): Expression => {
  const value = readExpression(node, reading);
  const type = typeOf(value);
  if (type.kind !== "maybe" || type.of.kind !== "int" || type.null) return readInt(node, reading);
  return { kind: "choose", test: missing(value, "undefined"), yes: { kind: "length", of }, no: unwrap(value, node, reading), type: INT };
};

const readTextMethod = (method: string, node: ts.CallExpression, of: Expression, reading: Reading): Expression | null => {
  const text = (i: number): Expression => readExpression(node.arguments[i] ?? node, reading, TEXT);
  if (method in HIDDEN) {
    argumentsOf(node, 0);
    return hidden(method, HIDDEN[method] ?? String, of, TEXT, reading);
  }
  switch (method) {
    case "charCodeAt": {
      const [index] = argumentsOf(node, 0, 1);
      return { kind: "item", at: reading.place(node), of, index: index === undefined ? { kind: "int", value: 0 } : readInt(index, reading), type: INT };
    }
    case "charAt": {
      const [index] = argumentsOf(node, 1) as [ts.Expression];
      const from = readInt(index, reading);
      return { kind: "slice", of, from, to: { kind: "operation", operator: "add", at: reading.place(index), left: from, right: { kind: "int", value: 1 } }, swaps: true, type: TEXT };
    }
    case "startsWith":
    case "endsWith":
    case "includes":
      argumentsOf(node, 1);
      return { kind: method === "startsWith" ? "starts" : method === "endsWith" ? "ends" : "contains", of, part: text(0) };
    case "indexOf":
    case "lastIndexOf":
      argumentsOf(node, 1);
      return { kind: "position", of, part: text(0), last: method === "lastIndexOf" };
    case "split": {
      const [by] = argumentsOf(node, 1) as [ts.Expression];
      return { kind: "split", of, by: readExpression(by, reading, TEXT), type: { kind: "list", item: TEXT } };
    }
    case "concat":
      return pieces([of, ...argumentsOf(node, 1, 10).map((_, i) => text(i))], TEXT);
    case "toString":
      argumentsOf(node, 0);
      return of;
    case "replace":
    case "replaceAll": {
      const [from, to] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
      if (!ts.isStringLiteralLike(to) || !(ts.isStringLiteralLike(from) || ts.isRegularExpressionLiteral(from))) throw new Refusal(node, `\`${method}\` is supported only with a written-out pattern and replacement`);
      const pattern = ts.isRegularExpressionLiteral(from) ? readPattern(from) : from.text;
      return hidden(`${method}(${from.getText()}, ${to.getText()})`, (value) => (method === "replace" ? value.replace(pattern, to.text) : value.replaceAll(pattern, to.text)), of, TEXT, reading);
    }
    case "padStart":
    case "padEnd": {
      const [size, fill] = argumentsOf(node, 1, 2) as [ts.Expression, ts.Expression | undefined];
      if (!ts.isNumericLiteral(size) || (fill !== undefined && !ts.isStringLiteralLike(fill))) throw new Refusal(node, `\`${method}\` is supported only with a written-out length and filling`);
      return hidden(`${method}(${size.text}, ${fill?.getText() ?? ""})`, (value) => value[method](Number(size.text), fill?.text ?? " "), of, TEXT, reading);
    }
    default:
      return null;
  }
};

const readListMethod = (method: string, node: ts.CallExpression, of: Expression, type: TypeOf<"list">, reading: Reading, want: Type | null): Expression | null => {
  if (type.typed === true && (method === "map" || method === "concat")) throw new Refusal(node, `\`.${method}()\` is not supported here`);
  switch (method) {
    case "every":
    case "some":
      return { kind: method, at: reading.place(node), of, ...readCallback(method, node, type.item, reading, null, true) };
    case "map": {
      const item = want?.kind === "list" ? want.item : null;
      const callback = readCallback(method, node, type.item, reading, item, false);
      return { kind: "map", at: reading.place(node), of, ...callback, type: { kind: "list", item: item ?? typeOf(callback.body) } };
    }
    case "join": {
      const [by] = argumentsOf(node, 0, 1);
      if (type.item.kind !== "text") throw new Refusal(node, "`join` is supported only on an array of strings");
      return { kind: "joined", of: coerce(of, { kind: "list", item: TEXT }, node, reading), by: by === undefined ? { kind: "text", value: "," } : readExpression(by, reading, TEXT) };
    }
    case "filter":
      return { kind: "filter", at: reading.place(node), of, ...readCallback(method, node, type.item, reading, null, true), type };
    case "find":
      if (type.item.kind === "maybe" || type.item.kind === "any") throw new Refusal(node, "`find` is not supported yet on items that may be undefined");
      return { kind: "find", at: reading.place(node), of, ...readCallback(method, node, type.item, reading, null, true), type: maybe(type.item, { undefined: true }) };
    case "findIndex":
      return { kind: "findIndex", at: reading.place(node), of, ...readCallback(method, node, type.item, reading, null, true), type: INT };
    case "includes":
    case "has": {
      const [value] = argumentsOf(node, 1) as [ts.Expression];
      if (!isPlain(type.item)) throw new Refusal(node, `\`${method}\` on objects and arrays asks for the same object, which is not supported`);
      const own = readExpression(value, reading);
      const item = join(type.item, typeOf(own));
      if (item === null) throw new Refusal(value, `this must be ${describe(type.item)}, and it is ${describe(typeOf(own))}`);
      return { kind: "includes", of: coerce(of, { kind: "list", item }, node, reading), value: coerce(own, item, value, reading) };
    }
    case "concat": {
      const [value] = argumentsOf(node, 1) as [ts.Expression];
      return { kind: "concat", left: of, right: readExpression(value, reading, type), type };
    }
    default:
      return null;
  }
};

const readMath = (callee: ts.Expression, node: ts.CallExpression, reading: Reading): Expression | null => {
  for (const [name, operator] of [["floor", "idiv"], ["ceil", "ceil"], ["trunc", "trunc"]] as const) {
    if (!isGlobal(callee, "Math", name, reading)) continue;
    const [value] = argumentsOf(node, 1) as [ts.Expression];
    const quotient = bare(value);
    if (ts.isBinaryExpression(quotient) && quotient.operatorToken.kind === ts.SyntaxKind.SlashToken) return { kind: "operation", operator, at: reading.place(node), left: readInt(quotient.left, reading), right: readInt(quotient.right, reading) };
    if (ts.isNumericLiteral(quotient) || !ts.isBinaryExpression(quotient)) return readInt(value, reading);
    throw new Refusal(node, `\`Math.${name}\` is supported only around a division, as in Math.${name}(a / b)`);
  }
  const library = ts.isIdentifier(callee) && reading.lookup(callee.text) === undefined ? reading.parsed.imports.get(callee.text) : undefined;
  if (library === "idiv") {
    const [left, right] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    return { kind: "operation", operator: "idiv", at: reading.place(node), left: readInt(left, reading), right: readInt(right, reading) };
  }
  for (const [name, kind] of [["min", "least"], ["max", "greatest"]] as const) {
    if (library !== name && !isGlobal(callee, "Math", name, reading)) continue;
    return argumentsOf(node, library === name ? 2 : 1, 20).map((value) => readInt(value, reading)).reduce((left, right) => ({ kind, left, right }));
  }
  if (isGlobal(callee, "Math", "abs", reading)) return { kind: "absolute", value: readInt(argumentsOf(node, 1)[0] ?? node, reading) };
  if (isGlobal(callee, "Math", "sign", reading)) {
    const value = readInt(argumentsOf(node, 1)[0] ?? node, reading);
    const zero: Expression = { kind: "int", value: 0 };
    return { kind: "least", left: { kind: "int", value: 1 }, right: { kind: "greatest", left: { kind: "int", value: -1 }, right: { kind: "choose", test: { kind: "compare", operator: "===", left: value, right: zero }, yes: zero, no: value, type: INT } } };
  }
  if (isGlobal(callee, "Math", "imul", reading)) {
    const [left, right] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    return { kind: "bits", operator: "imul", left: readInt(left, reading), right: readInt(right, reading) };
  }
  return null;
};

const readRuleCall = (library: string | undefined, node: ts.CallExpression, reading: Reading): Expression | null => {
  if (library !== "sum" && library !== "same" && library !== "codes") return null;
  if (!reading.rule) throw new Refusal(node, `\`${library}\` is for theorems and invariants${library === "sum" ? "; use a loop in a proven function" : ""}`);
  if (library === "same") {
    const [left, right] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    const a = readExpression(left, reading);
    const type = typeOf(a);
    const b = readExpression(right, reading, ts.isObjectLiteralExpression(bare(right)) || ts.isArrayLiteralExpression(bare(right)) ? present(type) : null);
    return sameOf(a, b, node, reading, true);
  }
  const [value] = argumentsOf(node, 1) as [ts.Expression];
  return library === "sum" ? { kind: "sum", of: readExpression(value, reading, { kind: "list", item: INT }) } : { kind: "codes", of: readExpression(value, reading, TEXT) };
};

const readCall = (node: ts.CallExpression, reading: Reading, want: Type | null): Expression => {
  const callee = bare(node.expression);
  const library = ts.isIdentifier(callee) && reading.lookup(callee.text) === undefined ? reading.parsed.imports.get(callee.text) : undefined;
  const built = readMath(callee, node, reading) ?? readRuleCall(library, node, reading);
  if (built !== null) return built;
  if (isGlobal(callee, "Number", "isSafeInteger", reading) || isGlobal(callee, "Number", "isInteger", reading)) {
    const value = readExpression(argumentsOf(node, 1)[0] ?? node, reading);
    const type = typeOf(value);
    if (type.kind === "int") return TRUE;
    if (type.kind === "any" && isGlobal(callee, "Number", "isSafeInteger", reading)) return { kind: "typeof", value, word: "whole" };
    if (type.kind === "maybe" && type.of.kind === "int") return not(missing(value, "either"));
    throw new Refusal(node, "this check is supported on a whole number, or as Number.isSafeInteger on an unknown value");
  }
  if (isGlobal(callee, "Array", "isArray", reading)) {
    const value = readExpression(argumentsOf(node, 1)[0] ?? node, reading);
    const type = typeOf(value);
    if (type.kind === "any") return { kind: "typeof", value, word: "array" };
    return type.kind === "maybe" ? (type.of.kind === "list" && type.of.typed !== true ? not(missing(value, "either")) : FALSE) : { kind: "bool", value: type.kind === "list" && type.typed !== true };
  }
  if (isGlobal(callee, "Object", "hasOwn", reading)) {
    const [of, key] = argumentsOf(node, 2) as [ts.Expression, ts.Expression];
    const table = unwrap(readExpression(of, reading), of, reading);
    const type = typeOf(table);
    if (type.kind !== "table" || type.item.kind === "any" || (type.item.kind === "maybe" && type.item.undefined)) throw new Refusal(node, "`Object.hasOwn` is supported only on an object with any keys whose values are never undefined");
    return not(missing(entry(table, readExpression(key, reading, TEXT), node, reading, true), "undefined"));
  }
  const member = memberOf(callee);
  if (member !== null) {
    const { object, name } = member;
    if (ts.isRegularExpressionLiteral(bare(object)) && name === "test") {
      const pattern = readPattern(bare(object));
      if (pattern.global || pattern.sticky) throw new Refusal(node, "a pattern with the `g` or `y` flag remembers where it stopped, so its answer depends on earlier calls");
      return hidden(`${pattern.toString()}.test`, (value) => pattern.test(value), readExpression(argumentsOf(node, 1)[0] ?? node, reading, TEXT), BOOL, reading);
    }
    if (ts.isIdentifier(object) && reading.lookup(object.text) === undefined && reading.constant(object.text, object) === undefined) throw new Refusal(node, `\`${callee.getText()}\` is not supported here`);
    const of = unwrap(readExpression(object, reading), object, reading);
    const type = typeOf(of);
    if (name === "slice" && (type.kind === "text" || type.kind === "list")) {
      const [from, to] = argumentsOf(node, 0, 2);
      return { kind: "slice", of, from: from === undefined ? { kind: "int", value: 0 } : readInt(from, reading), to: to === undefined ? null : readEnd(to, of, reading), swaps: false, type: type.kind === "text" ? TEXT : type };
    }
    if (name === "substring" && type.kind === "text") {
      const [from, to] = argumentsOf(node, 1, 2);
      return { kind: "slice", of, from: readInt(from ?? node, reading), to: to === undefined ? null : readEnd(to, of, reading), swaps: true, type: TEXT };
    }
    if (name === "at" && (type.kind === "text" || type.kind === "list")) return peek(of, readInt(argumentsOf(node, 1)[0] ?? node, reading), node, true);
    if ((name === "toString" || name === "toFixed") && type.kind === "int" && node.arguments.length === 0) return shown(of, node);
    const read = type.kind === "text" ? readTextMethod(name, node, of, reading) : type.kind === "list" ? readListMethod(name, node, of, type, reading, want) : null;
    if (read !== null) return read;
    throw new Refusal(node, `\`.${name}()\` is not supported here`);
  }
  if (!ts.isIdentifier(callee)) throw new Refusal(node, "this call is not supported");
  if (reading.lookup(callee.text) !== undefined) throw new Refusal(node, `\`${callee.text}\` is a value given to this function, so what it does is not known`);
  if (reading.inside) {
    const values = argumentsOf(node, 0, 20).map((value) => readExpression(value, reading));
    const written = reading.inline(node, callee.text, values, reading);
    if (written !== undefined) return written;
  } else {
    const result = reading.call(node, callee.text, reading);
    if (result !== undefined) return result;
  }
  if (callee.text === "String" || callee.text === "Boolean") {
    const [value] = argumentsOf(node, 1) as [ts.Expression];
    return callee.text === "String" ? shown(readExpression(value, reading), value) : readTest(value, reading);
  }
  throw new Refusal(node, `calling \`${callee.text}\` is not supported yet`);
};

/** The value `a` has when it is not true: null, undefined, an empty string or zero. */
const falseOf = (a: Expression, node: ts.Node): Expression => {
  const type = typeOf(a);
  if (type.kind === "text") return word("");
  if (type.kind === "int") return { kind: "int", value: 0 };
  if (type.kind !== "maybe" || type.of.kind === "text" || type.of.kind === "int" || type.of.kind === "bool") return a;
  if (type.null && type.undefined) return { kind: "choose", test: missing(a, "null"), yes: { ...NULL, type: maybe(NEVER, { null: true, undefined: true }) } as Expression, no: { ...UNDEFINED, type: maybe(NEVER, { null: true, undefined: true }) } as Expression, type: maybe(NEVER, { null: true, undefined: true }) };
  if (!type.null && !type.undefined) throw new Refusal(node, "this side is always true");
  return type.null ? NULL : UNDEFINED;
};

const readBinary = (node: ts.BinaryExpression, reading: Reading, want: Type | null): Expression => {
  const token = node.operatorToken.kind;
  const operator = OPERATORS.get(token);
  if (operator !== undefined) return { kind: "operation", operator, at: reading.place(node), left: readInt(node.left, reading), right: readInt(node.right, reading) };
  const bits = BITS.get(token);
  if (bits !== undefined) return { kind: "bits", operator: bits, left: readInt(node.left, reading), right: readInt(node.right, reading) };
  if (token === ts.SyntaxKind.PlusToken) {
    const left = readExpression(node.left, reading);
    const right = readExpression(node.right, reading);
    return plus(left, right, node, node.left, node.right, reading);
  }
  if (token === ts.SyntaxKind.AmpersandAmpersandToken || token === ts.SyntaxKind.BarBarToken) {
    const both = token === ts.SyntaxKind.AmpersandAmpersandToken;
    const left = readExpression(node.left, reading);
    const right = readExpression(node.right, reading, typeOf(left).kind === "bool" ? null : want);
    if (typeOf(left).kind === "bool" && typeOf(right).kind === "bool") return { kind: both ? "and" : "or", left, right };
    if (typeOf(left).kind === "bool") throw new Refusal(node, `\`${both ? "&&" : "||"}\` gives true or false or ${describe(typeOf(right))} here; use a test`);
    const test = truthOf(left, node.left, reading);
    return both ? choose(test, right, falseOf(left, node.left), node, reading) : choose(test, unwrap(left, node.left, reading), right, node, reading);
  }
  if (token === ts.SyntaxKind.QuestionQuestionToken) {
    const left = readExpression(node.left, reading);
    if (typeOf(left).kind === "any") throw new Refusal(node, "`??` on an unknown value is not supported yet");
    const right = readExpression(node.right, reading, want);
    return typeOf(left).kind === "maybe" ? choose(missing(left, "either"), right, typeOf(left).kind === "maybe" && present(typeOf(left)).kind === "never" ? right : unwrap(left, node.left, reading), node, reading) : left;
  }
  const comparison = COMPARISONS.get(token);
  if (comparison !== undefined) {
    const left = readExpression(node.left, reading);
    if (present(typeOf(left)).kind === "text") throw new Refusal(node, "comparing the order of strings is not supported yet");
    return { kind: "compare", operator: comparison, left: coerce(left, INT, node.left, reading), right: readInt(node.right, reading) };
  }
  if (token === ts.SyntaxKind.EqualsEqualsEqualsToken || token === ts.SyntaxKind.EqualsEqualsToken) return readSame(node, reading, token === ts.SyntaxKind.EqualsEqualsToken);
  if (token === ts.SyntaxKind.ExclamationEqualsEqualsToken || token === ts.SyntaxKind.ExclamationEqualsToken) {
    const same = readSame(node, reading, token === ts.SyntaxKind.ExclamationEqualsToken);
    return same.kind === "compare" ? { ...same, operator: "!==" } : not(same);
  }
  if (token === ts.SyntaxKind.SlashToken) throw new Refusal(node, "`/` can give a decimal; use Math.floor(a / b)");
  if (token === ts.SyntaxKind.EqualsToken) throw new Refusal(node, "an assignment must be a statement of its own");
  if (token === ts.SyntaxKind.InKeyword) throw new Refusal(node, "`in` also finds what every object inherits; use Object.hasOwn");
  throw new Refusal(node, `\`${node.operatorToken.getText()}\` is not supported`);
};

/** `left + right`: a sum of whole numbers, or two strings joined. */
export const plus = (left: Expression, right: Expression, node: ts.Node, leftNode: ts.Node, rightNode: ts.Node, reading: Pick<Reading, "place">): Expression => {
  const isText = (value: Expression): boolean => typeOf(value).kind === "text";
  if (isText(left) || isText(right)) return pieces([shown(isText(right) ? left : left, leftNode), shown(right, rightNode)], TEXT);
  if (present(typeOf(left)).kind === "text" && present(typeOf(right)).kind === "text") return pieces([coerce(left, TEXT, leftNode, reading), coerce(right, TEXT, rightNode, reading)], TEXT);
  return { kind: "operation", operator: "add", at: reading.place(node), left: coerce(left, INT, leftNode, reading), right: coerce(right, INT, rightNode, reading) };
};

/** The name of a field as it is written: a word, a whole number, or a constant in brackets. */
const keyOf = (name: ts.PropertyName, reading: Reading): string | null => {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  if (ts.isNumericLiteral(name)) return String(Number(name.text));
  if (!ts.isComputedPropertyName(name)) return null;
  const key = readExpression(name.expression, reading);
  return key.kind === "text" || key.kind === "int" ? String(key.value) : null;
};

const readObject = (node: ts.ObjectLiteralExpression, reading: Reading, want: Type | null): Expression => {
  const wanted = want === null ? null : present(want);
  const computed = node.properties.some((property) => property.name !== undefined && ts.isComputedPropertyName(property.name));
  if (wanted?.kind === "table" || (computed && wanted?.kind !== "record")) {
    const item = wanted?.kind === "table" ? wanted.item : null;
    let over: Expression | null = null;
    const entries: Array<{ key: Expression; value: Expression }> = [];
    let own: Type = item ?? NEVER;
    for (const [i, property] of node.properties.entries()) {
      if (ts.isSpreadAssignment(property) && i === 0 && wanted?.kind === "table") {
        over = readExpression(property.expression, reading, wanted);
        continue;
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        entries.push({ key: word(property.name.text), value: readExpression(property.name, reading, item) });
      } else if (ts.isPropertyAssignment(property)) {
        const key = ts.isComputedPropertyName(property.name) ? readExpression(property.name.expression, reading, TEXT) : word(ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name) || ts.isNumericLiteral(property.name) ? property.name.text : "");
        if (key.kind === "text" && key.value === "__proto__") throw new Refusal(property, "`__proto__` is not an ordinary key");
        entries.push({ key, value: readExpression(property.initializer, reading, item) });
      } else throw new Refusal(property, "this part of an object is not supported yet");
      if (item === null) {
        const joined = join(own, typeOf(entries.at(-1)?.value ?? FALSE));
        if (joined === null) throw new Refusal(property, "the values of this object have different types");
        own = joined;
      }
    }
    return { kind: "table", over, entries: entries.map((e) => ({ key: e.key, value: coerce(e.value, own, node, reading) })), type: { kind: "table", item: own } };
  }
  const target = wanted?.kind === "record" && !wanted.tuple ? wanted : null;
  const fields: Array<{ name: string; value: Expression }> = [];
  const set = (name: string, value: Expression, at: ts.Node): void => {
    const i = fields.findIndex((field) => field.name === name);
    if (i !== -1) {
      const type = typeOf(value);
      if (ts.isSpreadAssignment(at) && type.kind === "maybe" && type.undefined) throw new Refusal(at, `\`${name}\` may be left out of what is spread, so which value stays is not known`);
      fields.splice(i, 1);
    }
    fields.push({ name, value });
  };
  for (const property of node.properties) {
    if (ts.isSpreadAssignment(property)) {
      const base = unwrap(readExpression(property.expression, reading), property.expression, reading);
      const type = typeOf(base);
      if (type.kind !== "record" || type.tuple) throw new Refusal(property, `this must be an object, and it is ${describe(type)}`);
      if (type.closed.size > 0) throw new Refusal(property, `this copies \`${[...type.closed.keys()][0] ?? ""}\`, which cannot be read`);
      for (const field of type.fields) set(field.name, fieldOf(base, field.name, property, reading), property);
      continue;
    }
    const name = property.name === undefined ? null : keyOf(property.name, reading);
    if ((!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) || name === null) throw new Refusal(property, "this part of an object is not supported yet");
    if (name === "__proto__") throw new Refusal(property, "`__proto__` is not an ordinary key");
    const type = target?.fields.find((field) => field.name === name)?.type ?? null;
    set(name, readExpression(ts.isPropertyAssignment(property) ? property.initializer : property.name, reading, type), property);
  }
  if (target !== null) return completed(fields, target, node, reading);
  return { kind: "record", fields, type: { kind: "record", name: "", tuple: false, fields: fields.map((field): Field => ({ name: field.name, type: typeOf(field.value) })), closed: new Map() } };
};

const readArrayLiteral = (node: ts.ArrayLiteralExpression, reading: Reading, want: Type | null): Expression => {
  const wanted = want === null ? null : present(want);
  if (wanted?.kind === "record" && wanted.tuple) {
    if (node.elements.length !== wanted.fields.length || node.elements.some((e) => ts.isSpreadElement(e))) throw new Refusal(node, `this tuple needs ${String(wanted.fields.length)} items`);
    return { kind: "record", type: wanted, fields: wanted.fields.map((field, i) => ({ name: field.name, value: readExpression(node.elements[i] ?? node, reading, field.type) })) };
  }
  let item: Type | null = wanted?.kind === "list" ? wanted.item : null;
  const parts = node.elements.map((element): { items: Expression | null; list: Expression | null } => {
    if (ts.isOmittedExpression(element)) throw new Refusal(node, "an array with holes is not supported");
    if (!ts.isSpreadElement(element)) return { items: readExpression(element, reading, item), list: null };
    const list = unwrap(readExpression(element.expression, reading), element.expression, reading);
    if (typeOf(list).kind === "text") throw new Refusal(element, "`...` on a string gives whole characters, not 16-bit units, which is not supported yet");
    if (typeOf(list).kind !== "list") throw new Refusal(element, "only an array can be copied this way");
    return { items: null, list };
  });
  if (item === null) {
    item = NEVER;
    for (const part of parts) {
      const list = part.list === null ? null : typeOf(part.list);
      const joined: Type | null = join(item, part.items === null ? (list?.kind === "list" ? list.item : NEVER) : typeOf(part.items));
      if (joined === null) throw new Refusal(node, "the items of this array have different types");
      item = joined;
    }
  }
  const type: Type = { kind: "list", item };
  const own = item;
  const lists: Expression[] = [];
  let run: Expression[] = [];
  const flush = (): void => {
    if (run.length > 0) lists.push({ kind: "list", items: run, type });
    run = [];
  };
  for (const part of parts) {
    if (part.items !== null) run.push(coerce(part.items, own, node, reading));
    else if (part.list !== null) {
      flush();
      lists.push(coerce(part.list, type, node, reading));
    }
  }
  flush();
  if (lists.length === 0) return { kind: "list", items: [], type };
  return lists.reduce((left, right) => ({ kind: "concat", left, right, type }));
};

/** What comes before the first `?.` of a chain that is not read yet. */
const optionalBase = (node: ts.Expression, reading: Reading): ts.Expression | null => {
  let found: ts.Expression | null = null;
  let own: ts.Node = node;
  while (ts.isOptionalChain(own) && !ts.isNonNullChain(own)) {
    if (own.questionDotToken !== undefined && !reading.known.has(own.expression)) found = own.expression;
    own = own.expression;
  }
  return found;
};

const readPlain = (node: ts.Expression, reading: Reading, want: Type | null): Expression => {
  const known = reading.known.get(node);
  if (known !== undefined) return known;
  if (ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) return readExpression(node.expression, reading, want);
  if (ts.isNumericLiteral(node)) {
    const value = Number(node.text);
    if (!Number.isSafeInteger(value)) throw new Refusal(node, "this number is not a whole number JavaScript represents exactly");
    return { kind: "int", value };
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return TRUE;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return FALSE;
  if (ts.isStringLiteralLike(node)) return word(node.text);
  if (ts.isTemplateExpression(node)) return pieces([word(node.head.text), ...node.templateSpans.flatMap((span) => [shown(readExpression(span.expression, reading), span.expression), word(span.literal.text)])], TEXT);
  const nothing = isNothing(node, reading);
  if (nothing !== null) return nothing === "null" ? NULL : UNDEFINED;
  if (ts.isIdentifier(node)) {
    const value = reading.lookup(node.text) ?? reading.constant(node.text, node);
    if (value === undefined) throw new Refusal(node, `\`${node.text}\` is not a variable this can use`);
    return value;
  }
  if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.ExclamationToken) return not(readTest(node.operand, reading));
    if (node.operator === ts.SyntaxKind.MinusToken) {
      const value = readInt(node.operand, reading);
      return value.kind === "int" ? { kind: "int", value: 0 - value.value } : { kind: "negate", value };
    }
    if (node.operator === ts.SyntaxKind.TildeToken) return { kind: "bits", operator: "bitxor", left: readInt(node.operand, reading), right: { kind: "int", value: -1 } };
    if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) throw new Refusal(node, "`++` and `--` must be statements of their own");
    throw new Refusal(node, "this operator is not supported");
  }
  if (ts.isPostfixUnaryExpression(node)) throw new Refusal(node, "`++` and `--` must be statements of their own");
  if (ts.isBinaryExpression(node)) return readBinary(node, reading, want);
  if (ts.isConditionalExpression(node)) return choose(readTest(node.condition, reading), readExpression(node.whenTrue, reading, want), readExpression(node.whenFalse, reading, want), node, reading);
  const base = optionalBase(node, reading);
  if (base !== null) {
    const value = readExpression(base, reading);
    if (typeOf(value).kind === "any") throw new Refusal(node, "`?.` on an unknown value is not supported yet");
    if (typeOf(value).kind !== "maybe") return readExpression(node, { ...reading, known: new Map([...reading.known, [base, value]]) }, want);
    const inner = readExpression(node, { ...reading, known: new Map([...reading.known, [base, unwrap(value, base, reading)]]) });
    const type = maybe(typeOf(inner), { undefined: true });
    if (type.kind === "any") throw new Refusal(node, "`?.` that reads an unknown value is not supported yet");
    return { kind: "choose", test: missing(value, "either"), yes: { kind: "nothing", value: "undefined", type }, no: coerce(inner, type, node, reading), type };
  }
  if (ts.isNonNullExpression(node)) {
    const value = readExpression(node.expression, reading);
    return typeOf(value).kind === "maybe" ? unwrap(value, node.expression, reading) : value;
  }
  if (ts.isElementAccessExpression(node)) return readElement(node, reading);
  if (ts.isPropertyAccessExpression(node)) {
    if (isGlobal(node, "Number", "MAX_SAFE_INTEGER", reading)) return { kind: "int", value: Number.MAX_SAFE_INTEGER };
    if (isGlobal(node, "Number", "MIN_SAFE_INTEGER", reading)) return { kind: "int", value: Number.MIN_SAFE_INTEGER };
    const of = unwrap(readExpression(node.expression, reading), node.expression, reading);
    const kind = typeOf(of).kind;
    if (node.name.text === "length" && (kind === "list" || kind === "text")) return { kind: "length", of };
    return fieldOf(of, node.name.text, node, reading);
  }
  if (ts.isCallExpression(node)) return readCall(node, reading, want);
  if (ts.isArrayLiteralExpression(node)) return readArrayLiteral(node, reading, want);
  if (ts.isObjectLiteralExpression(node)) return readObject(node, reading, want);
  if (ts.isAsExpression(node)) {
    if (ts.isConstTypeReference(node.type)) return readExpression(node.expression, reading, want);
    const type = readType(node.type, node, { project: reading.project, parsed: reading.parsed, whole: true });
    const value = readExpression(node.expression, reading);
    if (typeOf(value).kind !== "any" && !converts(typeOf(value), type)) throw new Refusal(node, `this cast changes ${describe(typeOf(value))} into ${describe(type)}, which cannot be proven`);
    const given = coerce(value, type, node, reading);
    return given.kind === "as" || JSON.stringify(typeOf(given)) !== JSON.stringify(typeOf(value)) ? { kind: "cast", at: reading.place(node), value: given, type } : given;
  }
  if (ts.isAwaitExpression(node)) throw new Refusal(node, "`await` is not supported");
  if (ts.isTypeOfExpression(node)) throw new Refusal(node, "`typeof` is supported only in a comparison with a written-out word");
  if (node.kind === ts.SyntaxKind.ThisKeyword) throw new Refusal(node, "`this` is not supported");
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) throw new Refusal(node, "a function as a value is not supported yet");
  if (ts.isNewExpression(node)) throw new Refusal(node, "`new` is not supported yet");
  throw new Refusal(node, "this expression is not supported");
};

/** Reads `node`, as a value of `want` when there is one, or throws a `Refusal` naming the part it cannot read. */
export const readExpression = (node: ts.Expression, reading: Reading, want: Type | null = null): Expression => {
  const value = readPlain(node, reading, want);
  return want === null ? value : coerce(value, want, node, reading);
};
