/** @file What the types of the internal form say about each other: which are the same to Lean, and which one holds two others. */

import { BOOL, INT, NEVER, TEXT } from "../form.ts";
import type { Expression, Type, TypeOf } from "../form.ts";

/** What Lean sees of a type: two types of one shape hold the same kind of value. */
export const shapeOf = (type: Type): string => {
  switch (type.kind) {
    case "list":
      return `[${shapeOf(type.item)}]`;
    case "maybe":
      return `?${shapeOf(type.of)}`;
    case "table":
      return `<${shapeOf(type.item)}>`;
    case "record":
      return `${type.tuple ? "(" : "{"}${type.fields.map((field) => `${JSON.stringify(field.name)}:${shapeOf(field.type)}`).join(",")}}`;
    default:
      return type.kind;
  }
};

/** A type as a message names it. */
export const describe = (type: Type): string => {
  switch (type.kind) {
    case "int":
      return type.range !== undefined ? `a whole number from ${String(type.range[0])} to ${String(type.range[1])}` : type.values === null ? "a whole number" : type.values.join(" | ");
    case "bool":
      return "true or false";
    case "text":
      return type.values === null ? "a string" : type.values.map((value) => JSON.stringify(value)).join(" | ");
    case "list":
      return `an array of ${type.item.kind === "int" ? "whole numbers" : type.item.kind === "text" ? "strings" : type.item.kind === "bool" ? "booleans" : "items"}`;
    case "maybe":
      return type.of.kind === "never" ? (type.null ? "null" : "undefined") : `${describe(type.of)} or ${[...(type.null ? ["null"] : []), ...(type.undefined ? ["undefined"] : [])].join(" or ")}`;
    case "record":
      return type.tuple ? "a tuple" : type.name === "" ? "an object" : `a \`${type.name}\``;
    case "table":
      return "an object with any keys";
    case "any":
      return "an unknown value";
    case "never":
      return "nothing";
  }
};

/** `type`, with `null` or `undefined` allowed as well. */
export const maybe = (type: Type, allows: { null?: boolean; undefined?: boolean }): Type => {
  const own = type.kind === "maybe" ? type : null;
  if (type.kind === "any") return type;
  return { kind: "maybe", of: own?.of ?? type, null: allows.null === true || own?.null === true, undefined: allows.undefined === true || own?.undefined === true };
};

/** The type of what `type` holds when it is there. */
export const present = (type: Type): Type => (type.kind === "maybe" ? type.of : type);

const unionOf = <T>(a: T[] | null, b: T[] | null): T[] | null => (a === null || b === null ? null : [...new Set([...a, ...b])]);

/** A type that holds every value of `a` and of `b`, or null when the tool has none. */
export const join = (a: Type, b: Type): Type | null => {
  if (a.kind === "never") return b;
  if (b.kind === "never") return a;
  if (a.kind === "maybe" || b.kind === "maybe") {
    const of = join(present(a), present(b));
    if (of === null) return null;
    const has = (type: Type, which: "null" | "undefined"): boolean => type.kind === "maybe" && type[which];
    return maybe(of, { null: has(a, "null") || has(b, "null"), undefined: has(a, "undefined") || has(b, "undefined") });
  }
  if (a.kind === "any" || b.kind === "any") return { kind: "any" };
  if (a.kind === "int" && b.kind === "int") return JSON.stringify(a) === JSON.stringify(b) ? a : { kind: "int", values: a.range === undefined && b.range === undefined ? unionOf(a.values, b.values) : null };
  if (a.kind === "text" && b.kind === "text") return { kind: "text", values: unionOf(a.values, b.values) };
  if (a.kind === "list" && b.kind === "list") {
    const item = a.typed === b.typed ? join(a.item, b.item) : null;
    return item === null ? null : { ...a, item };
  }
  if (a.kind === "table" && b.kind === "table") {
    const item = join(a.item, b.item);
    return item === null ? null : { kind: "table", item };
  }
  if (a.kind === "record" && b.kind === "record") {
    if (a.tuple !== b.tuple) return null;
    const names = [...new Set([...a.fields, ...b.fields].map((field) => field.name))];
    if (a.tuple && a.fields.length !== b.fields.length) return null;
    const fields = names.map((name) => {
      const left = a.fields.find((field) => field.name === name);
      const right = b.fields.find((field) => field.name === name);
      const type = left === undefined || right === undefined ? maybe((left ?? right)?.type ?? NEVER, { undefined: true }) : join(left.type, right.type);
      return type === null ? null : { name, type };
    });
    if (fields.includes(null)) return null;
    return { ...a, name: a.name === "" ? b.name : a.name, fields: fields.filter((field) => field !== null), closed: new Map([...a.closed, ...b.closed]) };
  }
  return a.kind === b.kind ? a : null;
};

/** The type a variable that can change starts with: `let level = "low"` may later hold any string. */
export const widen = (type: Type): Type => {
  switch (type.kind) {
    case "int":
      return INT;
    case "text":
      return TEXT;
    case "list":
    case "table":
      return { ...type, item: widen(type.item) };
    case "maybe":
      return { ...type, of: widen(type.of) };
    case "record":
      return type.name === "" ? { ...type, fields: type.fields.map((field) => ({ ...field, type: widen(field.type) })) } : type;
    default:
      return type;
  }
};

/** `type` with every whole number in it between `-size` and `size`. */
export const limited = (type: Type, size: number): Type => {
  switch (type.kind) {
    case "int":
      return type.values === null && type.range === undefined ? { ...type, range: [-size, size] } : type;
    case "list":
    case "table":
      return { ...type, item: limited(type.item, size) };
    case "maybe":
      return { ...type, of: limited(type.of, size) };
    case "record":
      return { ...type, fields: type.fields.map((field) => ({ ...field, type: limited(field.type, size) })) };
    case "any":
      return { ...type, whole: true };
    default:
      return type;
  }
};

/** The type of an expression. */
export const typeOf = (e: Expression): Type => {
  switch (e.kind) {
    case "int":
    case "operation":
    case "bits":
    case "negate":
    case "absolute":
    case "least":
    case "greatest":
    case "length":
    case "position":
    case "sum":
      return INT;
    case "text":
      return { kind: "text", values: [e.value] };
    case "letter":
    case "show":
    case "joined":
      return TEXT;
    case "codes":
      return { kind: "list", item: INT };
    case "call":
      return e.fn.result;
    case "bool":
    case "missing":
    case "typeof":
    case "compare":
    case "same":
    case "not":
    case "and":
    case "or":
    case "starts":
    case "ends":
    case "contains":
    case "includes":
    case "every":
    case "some":
      return BOOL;
    default:
      return e.type;
  }
};

/** Whether `===` compares two values of `type` by what they hold, rather than by which object they are. */
export const isPlain = (type: Type): boolean => (type.kind === "maybe" ? isPlain(type.of) : type.kind === "int" || type.kind === "bool" || type.kind === "text" || type.kind === "never");

/** Whether `type` is a list, whose items have the type `item`. */
export const isList = (type: Type): type is TypeOf<"list"> => type.kind === "list";
