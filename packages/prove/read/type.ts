/** @file Reads a type of the source into the internal form, following names through the files that declare them. */

import ts from "typescript";
import { ANY, BOOL, INT, NEVER, TEXT } from "../form.ts";
import type { Field, Type, TypeOf } from "../form.ts";
import { Refusal } from "./project.ts";
import type { Parsed, Project } from "./project.ts";
import { join, maybe } from "./types.ts";

/** Where a type is read: its file, and what the parameters of a generic type stand for. */
export interface TypeReading {
  project: Project;
  parsed: Parsed;
  /** Whether `number` is known to be a whole number here. */
  whole: boolean;
  parameters?: Map<string, Type>;
  open?: Set<ts.Node>;
}

const record = (name: string, fields: Field[], closed: Map<string, string> = new Map()): Type => ({ kind: "record", name, tuple: false, fields, closed });

/** The arrays whose items have a fixed number of bits, and the least and the most of each. Those of decimals are left out. */
export const TYPED: ReadonlyMap<string, [number, number]> = new Map([
  ["Int8Array", [-128, 127]],
  ["Uint8Array", [0, 255]],
  ["Uint8ClampedArray", [0, 255]],
  ["Int16Array", [-32768, 32767]],
  ["Uint16Array", [0, 65535]],
  ["Int32Array", [-2147483648, 2147483647]],
  ["Uint32Array", [0, 4294967295]],
]);

const nameOf = (node: ts.PropertyName): string | null => (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node) ? node.text : null);

/** The strings a type allows, when it names them all. */
const wordsOf = (type: Type, node: ts.Node): string[] => {
  if (type.kind !== "text" || type.values === null) throw new Refusal(node, `\`${node.getText()}\` does not name its keys`);
  return type.values;
};

const OTHER_KEYS = "keys the type does not name are not supported beside keys it names";

/** What `A & B` holds: the fields of both. */
const readIntersection = (node: ts.IntersectionTypeNode, at: ts.Node, reading: TypeReading): Type => {
  const fields = new Map<string, Field>();
  const closed = new Map<string, string>();
  for (const part of node.types) {
    const type = readType(part, at, reading);
    if (type.kind === "table") closed.set("[other keys]", OTHER_KEYS);
    else {
      const own = recordOf(type, node);
      for (const field of own.fields) {
        const known = fields.get(field.name);
        if (known !== undefined && JSON.stringify(known.type) !== JSON.stringify(field.type)) closed.set(field.name, "two types say what it is");
        fields.set(field.name, field);
      }
      for (const [key, reason] of own.closed) closed.set(key, reason);
    }
  }
  return record("", [...fields.values()].filter((field) => !closed.has(field.name)), closed);
};

const membersOf = (members: ts.NodeArray<ts.TypeElement>, name: string, node: ts.Node, reading: TypeReading, base: Type | null): Type => {
  const fields = new Map<string, Field>();
  const closed = new Map<string, string>();
  if (base?.kind === "record") {
    for (const field of base.fields) fields.set(field.name, field);
    for (const [key, reason] of base.closed) closed.set(key, reason);
  }
  for (const member of members) {
    if (ts.isIndexSignatureDeclaration(member)) {
      if (members.length > 1) {
        closed.set("[other keys]", OTHER_KEYS);
        continue;
      }
      if (member.parameters[0]?.type?.kind !== ts.SyntaxKind.StringKeyword) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
      return { kind: "table", item: readType(member.type, node, reading) };
    }
    const key = member.name === undefined ? null : nameOf(member.name);
    if (key === null) throw new Refusal(node, `the type \`${name === "" ? node.getText() : name}\` is not supported yet`);
    if (!ts.isPropertySignature(member)) {
      closed.set(key, "it is a function");
      continue;
    }
    try {
      const type = readType(member.type, member, reading);
      fields.set(key, { name: key, type: member.questionToken === undefined ? type : maybe(type, { undefined: true }) });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      closed.set(key, error.message);
    }
  }
  return record(name, [...fields.values()], closed);
};

/** The fields an object of a class holds. What it can do is left out, and so are the fields only the class can read. */
const readClass = (node: ts.ClassDeclaration, name: string, reading: TypeReading, base: TypeOf<"record"> | null): Type => {
  const fields = new Map<string, Field>(base?.fields.map((field) => [field.name, field]));
  const closed = new Map<string, string>(base?.closed);
  const add = (key: string, own: ts.PropertyDeclaration | ts.ParameterDeclaration): void => {
    const word = own.initializer?.kind;
    const plain = word === ts.SyntaxKind.NumericLiteral && (reading.whole || reading.project.wholeNumbers) ? INT : word === ts.SyntaxKind.StringLiteral ? TEXT : word === ts.SyntaxKind.TrueKeyword || word === ts.SyntaxKind.FalseKeyword ? BOOL : null;
    try {
      const type = own.type === undefined && plain !== null ? plain : readType(own.type ?? ts.getJSDocType(own), own, reading);
      fields.set(key, { name: key, type: own.questionToken === undefined ? type : maybe(type, { undefined: true }) });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      closed.set(key, error.message);
    }
  };
  for (const member of node.members) {
    if (ts.isConstructorDeclaration(member)) for (const own of member.parameters) if (ts.isParameterPropertyDeclaration(own, member) && ts.isIdentifier(own.name)) add(own.name.text, own);
    if (member.name === undefined || (ts.canHaveModifiers(member) && ts.getModifiers(member)?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) === true)) continue;
    const key = nameOf(member.name);
    if (key === null) continue;
    if (ts.isPropertyDeclaration(member)) add(key, member);
    else closed.set(key, "it is a function");
  }
  return record(name, [...fields.values()], closed);
};

const readUnion = (node: ts.UnionTypeNode, at: ts.Node, reading: TypeReading): Type => {
  let found: Type = NEVER;
  for (const part of node.types) {
    const type = readType(part, at, reading);
    if ((found.kind === "record" || (found.kind === "maybe" && found.of.kind === "record")) && (type.kind === "maybe" ? type.of : type).kind === "record") throw new Refusal(node, "a union of objects is not supported yet");
    const joined = join(found, type);
    if (joined === null) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
    found = joined;
  }
  return found;
};

const recordOf = (type: Type, node: ts.Node): TypeOf<"record"> => {
  if (type.kind !== "record" || type.tuple) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
  return type;
};

/** A name with the types given to it. */
type Reference = ts.TypeReferenceNode | ts.ImportTypeNode | ts.ExpressionWithTypeArguments;

const readUtility = (name: string, node: Reference, at: ts.Node, reading: TypeReading): Type | null => {
  const [first, second] = node.typeArguments ?? [];
  if (first === undefined) return null;
  const read = (part: ts.TypeNode): Type => readType(part, at, reading);
  switch (name) {
    case "Array":
    case "ReadonlyArray":
      return { kind: "list", item: read(first) };
    case "Readonly":
      return read(first);
    case "NonNullable": {
      const type = read(first);
      return type.kind === "maybe" ? type.of : type;
    }
    case "Partial":
    case "Required": {
      const type = recordOf(read(first), node);
      return { ...type, fields: type.fields.map((field) => ({ ...field, type: name === "Partial" ? maybe(field.type, { undefined: true }) : field.type.kind === "maybe" ? (field.type.null ? { ...field.type, undefined: false } : field.type.of) : field.type })) };
    }
    case "Pick":
    case "Omit": {
      if (second === undefined) return null;
      const type = recordOf(read(first), node);
      const keys = new Set(wordsOf(read(second), second));
      const kept = (key: string): boolean => keys.has(key) === (name === "Pick");
      return { ...type, fields: type.fields.filter((field) => kept(field.name)), closed: new Map([...type.closed].filter(([key]) => kept(key))) };
    }
    case "Exclude":
    case "Extract": {
      if (second === undefined) return null;
      const removed = new Set(wordsOf(read(second), second));
      return { kind: "text", values: wordsOf(read(first), first).filter((word) => removed.has(word) === (name === "Extract")) };
    }
    case "Record": {
      if (second === undefined) return null;
      const key = read(first);
      const item = read(second);
      if (key.kind === "text" && key.values === null) return { kind: "table", item };
      if ((key.kind !== "text" && key.kind !== "int") || key.values === null) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
      return record("", key.values.map((word) => ({ name: String(word), type: item })));
    }
    default:
      return null;
  }
};

/** Whether `name` in `parsed` is the whole-number type of the library, or the file's own alias for `number`. */
const isInt = (name: string, reading: TypeReading): boolean => {
  if (name !== "Int") return false;
  const own = reading.project.find(reading.parsed, name, "type");
  return own === null || (ts.isTypeAliasDeclaration(own.node) && own.node.type.kind === ts.SyntaxKind.NumberKeyword);
};

const readNamed = (name: string, node: Reference, found: ReturnType<Project["find"]>, at: ts.Node, reading: TypeReading): Type => {
  if (found === null) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
  const { node: declaration, parsed } = found;
  const open = reading.open ?? new Set<ts.Node>();
  if (open.has(declaration)) throw new Refusal(node, `the type \`${name}\` holds itself, which is not supported yet`);
  const parameters = new Map<string, Type>();
  const generic = ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration) ? (declaration.typeParameters ?? []) : [];
  for (const [i, parameter] of generic.entries()) {
    const argument = node.typeArguments?.[i];
    const type = argument === undefined ? (parameter.default === undefined ? null : readType(parameter.default, at, { ...reading, parsed, parameters })) : readType(argument, at, reading);
    if (type === null) throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
    parameters.set(parameter.name.text, type);
  }
  const inner: TypeReading = { ...reading, parsed, parameters, open: new Set([...open, declaration]) };
  const named = (type: Type): Type => (type.kind === "record" && type.name === "" ? { ...type, name } : type);
  try {
    if (ts.isTypeAliasDeclaration(declaration)) return named(readType(declaration.type, at, inner));
    if (ts.isInterfaceDeclaration(declaration)) {
      let base: Type | null = null;
      for (const parent of declaration.heritageClauses?.flatMap((clause) => [...clause.types]) ?? []) {
        if (!ts.isIdentifier(parent.expression)) throw new Refusal(node, `the type \`${name}\` is not supported yet`);
        const type = readUtility(parent.expression.text, parent, at, inner) ?? readNamed(parent.expression.text, parent, reading.project.find(parsed, parent.expression.text, "type"), at, inner);
        const own = recordOf(type, node);
        base = base === null ? own : { ...own, fields: [...(base as TypeOf<"record">).fields, ...own.fields], closed: new Map([...(base as TypeOf<"record">).closed, ...own.closed]) };
      }
      return membersOf(declaration.members, name, node, inner, base);
    }
    if (ts.isClassDeclaration(declaration) && declaration.typeParameters === undefined) {
      const parent = declaration.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
      if (parent === undefined) return readClass(declaration, name, inner, null);
      if (!ts.isIdentifier(parent.expression)) throw new Refusal(node, `the type \`${name}\` is not supported yet`);
      return readClass(declaration, name, inner, recordOf(readNamed(parent.expression.text, parent, reading.project.find(parsed, parent.expression.text, "type"), at, inner), node));
    }
    if (ts.isJSDocTypedefTag(declaration) && declaration.typeExpression !== undefined) {
      if (ts.isJSDocTypeExpression(declaration.typeExpression)) return named(readType(declaration.typeExpression.type, at, inner));
      return readJSDocLiteral(declaration.typeExpression, name, inner);
    }
  } catch (error) {
    if (error instanceof Refusal && error.node.getSourceFile() !== reading.parsed.tree) throw new Refusal(node, error.message);
    throw error;
  }
  throw new Refusal(node, `\`${name}\` is not a type`);
};

/** Reads a `@typedef {object}` with its `@property` lines. */
const readJSDocLiteral = (node: ts.JSDocTypeLiteral, name: string, reading: TypeReading): Type => {
  const fields: Field[] = [];
  const closed = new Map<string, string>();
  for (const tag of node.jsDocPropertyTags ?? []) {
    if (!ts.isIdentifier(tag.name)) continue;
    try {
      const type = readType(tag.typeExpression?.type, tag, reading);
      fields.push({ name: tag.name.text, type: tag.isBracketed ? maybe(type, { undefined: true }) : type });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      closed.set(tag.name.text, error.message);
    }
  }
  return node.isArrayType ? { kind: "list", item: record(name, fields, closed) } : record(name, fields, closed);
};

/** The type of a written-out constant such as `const Kind = { Land: 0, Sea: 1 } as const`, where each value is one of its own. */
const typeOfConstant = (node: ts.TypeQueryNode, reading: TypeReading): Type | null => {
  if (!ts.isIdentifier(node.exprName)) return null;
  const found = reading.project.find(reading.parsed, node.exprName.text, "value");
  if (found === null || !ts.isVariableDeclaration(found.node) || found.node.initializer === undefined || (ts.getCombinedNodeFlags(found.node) & ts.NodeFlags.Const) === 0) return null;
  const typeOfValue = (value: ts.Expression): Type | null => {
    if (ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value)) return typeOfValue(value.expression);
    if (ts.isStringLiteralLike(value)) return { kind: "text", values: [value.text] };
    if (value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword) return BOOL;
    const number = Number(ts.isNumericLiteral(value) || (ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand)) ? value.getText().replaceAll("_", "") : Number.NaN);
    if (Number.isSafeInteger(number)) return { kind: "int", values: [number] };
    if (!ts.isObjectLiteralExpression(value)) return null;
    const fields: Field[] = [];
    const closed = new Map<string, string>();
    for (const own of value.properties) {
      const key = own.name === undefined ? null : nameOf(own.name);
      if (key === null) return null;
      const type = ts.isPropertyAssignment(own) ? typeOfValue(own.initializer) : null;
      if (type === null) closed.set(key, "its value is not written out");
      else fields.push({ name: key, type });
    }
    return record("", fields, closed);
  };
  return typeOfValue(found.node.initializer);
};

/** The strings of a constant such as `const LEVELS = ["low", "high"] as const`. */
const readConstantItems = (node: ts.TypeQueryNode, reading: TypeReading): Type | null => {
  if (!ts.isIdentifier(node.exprName)) return null;
  const found = reading.project.find(reading.parsed, node.exprName.text, "value");
  if (found === null || !ts.isVariableDeclaration(found.node) || found.node.initializer === undefined) return null;
  let value = found.node.initializer;
  while (ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value)) value = value.expression;
  if (!ts.isArrayLiteralExpression(value)) return null;
  const words = value.elements.map((element) => (ts.isStringLiteralLike(element) ? element.text : null));
  return words.includes(null) ? null : { kind: "text", values: words.filter((word) => word !== null) };
};

/**
 * What a function's own type parameter stands for: what it extends, or a value
 * nothing is known of. A proof for every such value holds for each type given.
 */
const parameterOf = (name: string, node: ts.Node, at: ts.Node, reading: TypeReading): Type | null => {
  for (let own: ts.Node | undefined = node.parent; own !== undefined; own = own.parent) {
    const declared = ts.isJSDoc(own) ? (own.tags ?? []).flatMap((tag) => (ts.isJSDocTemplateTag(tag) ? [...tag.typeParameters] : [])) : ts.isFunctionLike(own) ? (own.typeParameters ?? []) : [];
    const found = declared.find((parameter) => parameter.name.text === name);
    if (found !== undefined) return found.constraint === undefined ? ANY : readType(found.constraint, at, reading);
  }
  return null;
};

/** `Range<0, 100>` */
const readRange = (node: ts.TypeReferenceNode | ts.ImportTypeNode): Type => {
  const [least, most] = (node.typeArguments ?? []).map((part) => Number(part.getText()));
  if (least === undefined || most === undefined || !Number.isSafeInteger(least) || !Number.isSafeInteger(most) || least > most) throw new Refusal(node, "`Range` takes the least and the most as whole numbers, such as Range<0, 100>");
  return { kind: "int", values: null, range: [least, most] };
};

/** The internal type a type annotation names. */
export const readType = (node: ts.TypeNode | undefined, at: ts.Node, reading: TypeReading): Type => {
  if (node === undefined) throw new Refusal(at, "this needs a type");
  if (ts.isParenthesizedTypeNode(node)) return readType(node.type, at, reading);
  if (ts.isJSDocNullableType(node)) return maybe(readType(node.type, at, reading), { null: true });
  if (ts.isJSDocOptionalType(node)) return maybe(readType(node.type, at, reading), { undefined: true });
  if (ts.isTypeOperatorNode(node)) {
    if (node.operator === ts.SyntaxKind.ReadonlyKeyword) return readType(node.type, at, reading);
    if (node.operator === ts.SyntaxKind.KeyOfKeyword) return { kind: "text", values: recordOf(readType(node.type, at, reading), node.type).fields.map((field) => field.name) };
  }
  switch (node.kind) {
    case ts.SyntaxKind.BooleanKeyword:
      return BOOL;
    case ts.SyntaxKind.StringKeyword:
      return TEXT;
    case ts.SyntaxKind.UnknownKeyword:
      return ANY;
    case ts.SyntaxKind.UndefinedKeyword:
      return maybe(NEVER, { undefined: true });
    case ts.SyntaxKind.NumberKeyword:
      if (reading.whole || reading.project.wholeNumbers) return INT;
      throw new Refusal(node, "`number` can hold decimals; use `Int` from @lightstart/prove");
    default:
  }
  if (ts.isLiteralTypeNode(node)) {
    const { literal } = node;
    if (literal.kind === ts.SyntaxKind.NullKeyword) return maybe(NEVER, { null: true });
    if (literal.kind === ts.SyntaxKind.TrueKeyword || literal.kind === ts.SyntaxKind.FalseKeyword) return BOOL;
    if (ts.isStringLiteralLike(literal)) return { kind: "text", values: [literal.text] };
    const value = ts.isPrefixUnaryExpression(literal) && ts.isNumericLiteral(literal.operand) ? -Number(literal.operand.text) : ts.isNumericLiteral(literal) ? Number(literal.text) : Number.NaN;
    if (Number.isSafeInteger(value)) return { kind: "int", values: [value] };
  }
  if (ts.isIntersectionTypeNode(node)) return readIntersection(node, at, reading);
  if (ts.isUnionTypeNode(node)) return readUnion(node, at, reading);
  if (ts.isArrayTypeNode(node)) return { kind: "list", item: readType(node.elementType, at, reading) };
  if (ts.isTupleTypeNode(node)) {
    const fields = node.elements.map((element, i): Field => {
      const own = ts.isNamedTupleMember(element) ? element.type : element;
      if (ts.isRestTypeNode(own) || ts.isOptionalTypeNode(own) || (ts.isNamedTupleMember(element) && (element.dotDotDotToken !== undefined || element.questionToken !== undefined))) throw new Refusal(node, "a tuple with optional or rest items is not supported yet");
      return { name: String(i), type: readType(own, at, reading) };
    });
    return { kind: "record", name: "", tuple: true, fields, closed: new Map() };
  }
  if (ts.isTypeQueryNode(node)) {
    const type = typeOfConstant(node, reading);
    if (type !== null) return type;
  }
  if (ts.isTypeLiteralNode(node)) return membersOf(node.members, "", node, reading, null);
  if (ts.isIndexedAccessTypeNode(node)) {
    let object = node.objectType;
    while (ts.isParenthesizedTypeNode(object)) object = object.type;
    if (ts.isTypeQueryNode(object) && node.indexType.kind === ts.SyntaxKind.NumberKeyword) {
      const items = readConstantItems(object, reading);
      if (items !== null) return items;
    }
    const type = readType(object, at, reading);
    if (type.kind === "record" && type.closed.size === 0 && ts.isTypeOperatorNode(node.indexType) && node.indexType.operator === ts.SyntaxKind.KeyOfKeyword && node.indexType.type.getText() === object.getText()) {
      const all = type.fields.reduce<Type | null>((joined, field) => (joined === null ? null : join(joined, field.type)), NEVER);
      if (all !== null) return all;
    }
    if (type.kind === "list" && node.indexType.kind === ts.SyntaxKind.NumberKeyword) return type.item;
    const key = ts.isLiteralTypeNode(node.indexType) && ts.isStringLiteral(node.indexType.literal) ? node.indexType.literal.text : null;
    const field = type.kind === "record" ? type.fields.find((f) => f.name === key) : undefined;
    if (field !== undefined) return field.type;
  }
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    const name = node.typeName.text;
    const parameter = reading.parameters?.get(name) ?? parameterOf(name, node, at, reading);
    if (parameter !== null) return parameter;
    if (isInt(name, reading)) return INT;
    if (name === "Range" && reading.project.find(reading.parsed, name, "type") === null) return readRange(node);
    const found = reading.project.find(reading.parsed, name, "type");
    const range = found === null ? TYPED.get(name) : undefined;
    if (range !== undefined) return { kind: "list", item: { kind: "int", values: null, range }, typed: true };
    const utility = found === null ? readUtility(name, node, at, reading) : null;
    return utility ?? readNamed(name, node, found, at, reading);
  }
  if (ts.isImportTypeNode(node) && node.qualifier !== undefined && ts.isIdentifier(node.qualifier) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
    if (node.argument.literal.text === "@lightstart/prove" && node.qualifier.text === "Int") return INT;
    if (node.argument.literal.text === "@lightstart/prove" && node.qualifier.text === "Range") return readRange(node);
    return readNamed(node.qualifier.text, node, reading.project.findIn(reading.parsed, node.argument.literal.text, node.qualifier.text, "type"), at, reading);
  }
  throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
};
