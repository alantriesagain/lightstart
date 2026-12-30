/**
 * @file Writes an expression as a Lean term, with what must hold for
 * JavaScript to give it a value: an index inside the array, a divisor that is
 * not zero, a value that is there. Rules and callbacks are written this way.
 */

import type { BitOperator, Comparison, Expression, Operator, Type } from "../form.ts";
import { shapeOf, typeOf } from "../read/types.ts";
import { INHERITED } from "../try/evaluate.ts";
import { fieldName, integer } from "./types.ts";
import type { Types } from "./types.ts";

const SIGNS: Record<Comparison, string> = { "<": "<", "<=": "≤", ">": ">", ">=": "≥", "===": "=", "!==": "≠" };

const PURE: Record<Operator, (left: string, right: string) => string> = {
  add: (left, right) => `(${left} + ${right})`,
  sub: (left, right) => `(${left} - ${right})`,
  mul: (left, right) => `(${left} * ${right})`,
  idiv: (left, right) => `(Js.quot ${left} ${right})`,
  ceil: (left, right) => `(-(Js.quot (-${left}) ${right}))`,
  trunc: (left, right) => `(${left}.tdiv ${right})`,
  rem: (left, right) => `(Js.left ${left} ${right})`,
};

const DIVIDES = new Set<Operator>(["idiv", "ceil", "trunc", "rem"]);

const BIT_NAMES: Record<BitOperator, string> = { bitand: "Js.bitAnd", bitor: "Js.bitOr", bitxor: "Js.bitXor", shl: "Js.shiftLeft", shr: "Js.shiftRight", ushr: "Js.shiftRightZero", imul: "Js.imul" };

const TESTS: Record<string, (text: string) => string> = {
  string: (text) => `(${text}.isText = true)`,
  number: (text) => `(${text}.isNumber = true)`,
  boolean: (text) => `(${text}.isBool = true)`,
  object: (text) => `(${text}.isObject = true)`,
  undefined: (text) => `(${text} = Js.Any.undefined)`,
  function: (text) => `(${text}.isFunction = true)`,
  whole: (text) => `(${text}.isWhole = true)`,
  true: (text) => `(${text}.isTrue = true)`,
  array: (text) => `(${text}.isArray = true)`,
};

/** What a variable is called where a rule is written. */
export type Names = (name: string) => string;

/** Each variable under its own name. */
export const sameNames: Names = (name) => name;

/** The statements of `parts` together. */
export const both = (parts: string[]): string => (parts.length === 0 ? "True" : parts.length === 1 ? (parts[0] ?? "") : `(${parts.join(" ∧ ")})`);

/** Something that must hold for a value to be right: what it is for, its place, and the statement. */
export interface Obligation {
  goal: "exact" | "inside" | "zero" | "present" | "cast" | "inherited" | "each";
  at: number;
  text: string;
}

/** Writes expressions against one set of types. */
export interface Rules {
  /** The value of `e`, right wherever its needs hold. */
  value: (e: Expression, names?: Names) => string;
  /** The test `e` as a statement, right wherever its needs hold. */
  truth: (e: Expression, names?: Names) => string;
  /** What must hold for `e` to have a value; with `exact`, also that every number stays exact. */
  obligations: (e: Expression, names?: Names, exact?: boolean) => Obligation[];
  /** The statements of the obligations of `e`. */
  needs: (e: Expression, names?: Names, exact?: boolean) => string[];
  /** That `e` has a value and is true. */
  holds: (e: Expression, names?: Names) => string;
  /** That `e` has a value and is false. */
  fails: (e: Expression, names?: Names) => string;
  /** What assuming `e` tells a proof: that it is not false. An input where it has no value must still be covered. */
  allows: (e: Expression, names?: Names) => string;
  /** That a value of this key is not one every object inherits, or null when the key shows it. */
  plainKey: (e: Extract<Expression, { kind: "entry" }>, names?: Names) => string | null;
}

/** Makes a writer of rules. */
export const createRules = (types: Types): Rules => {
  const convert = (text: string, from: Type, to: Type): string => {
    if (shapeOf(from) === shapeOf(to)) return text;
    if (to.kind === "any") {
      if (from.kind === "maybe") return `(Js.Maybe.toAny (fun v => ${convert("v", from.of, to)}) ${text})`;
      return from.kind === "int" ? `(Js.Any.whole ${text})` : from.kind === "bool" ? `(Js.Any.bool ${text})` : from.kind === "text" ? `(Js.Any.text ${text})` : "Js.Any.undefined";
    }
    if (to.kind === "maybe") {
      if (from.kind !== "maybe") return `(Js.Maybe.value ${convert(text, from, to.of)})`;
      return from.of.kind === "never" ? `(Js.Maybe.map (fun _ => (default : ${types.name(to.of)})) ${text})` : `(Js.Maybe.map (fun v => ${convert("v", from.of, to.of)}) ${text})`;
    }
    if (from.kind === "list" && to.kind === "list") return from.item.kind === "never" ? `(#[] : ${types.name(to)})` : `(${text}.map (fun v => ${convert("v", from.item, to.item)}))`;
    if (from.kind === "table" && to.kind === "table") return from.item.kind === "never" ? `(Js.Table.empty : ${types.name(to)})` : `(Js.Table.map (fun v => ${convert("v", from.item, to.item)}) ${text})`;
    if (from.kind === "record" && to.kind === "record")
      return types.make(
        to,
        (field) => {
          const own = from.fields.find((f) => f.name === field.name);
          return own === undefined ? `(Js.Maybe.undefined : ${types.name(field.type)})` : convert(`${text}.${fieldName(field.name)}`, own.type, field.type);
        },
      );
    throw new Error(`no conversion from ${shapeOf(from)} to ${shapeOf(to)}`);
  };

  /** That two values are the same at every depth; two tables are when every key gives the same. */
  const alike = (type: Type, left: string, right: string): string => {
    if (!shapeOf(type).includes("<")) return `(${left} = ${right})`;
    if (type.kind === "table") return `(Js.Table.Same ${left} ${right})`;
    if (type.kind === "maybe") return `(Js.Maybe.Same (fun a b => ${alike(type.of, "a", "b")}) ${left} ${right})`;
    if (type.kind === "record") return both(type.fields.map((field) => alike(field.type, `${left}.${fieldName(field.name)}`, `${right}.${fieldName(field.name)}`)));
    throw new Error("an array of objects with any keys cannot be compared");
  };

  const plainKey = (e: Extract<Expression, { kind: "entry" }>, names: Names = sameNames): string | null => {
    if (e.own || (e.key.kind === "text" && !INHERITED.includes(e.key.value))) return null;
    return `(${value(e.of, names)}.has ${value(e.key, names)} = true ∨ ¬Js.Inherited ${value(e.key, names)})`;
  };

  const peek = (e: Extract<Expression, { kind: "peek" }>, names: Names): string => {
    const of = value(e.of, names);
    const index = value(e.index, names);
    const at = e.back ? `(Js.fromEnd ${of} ${index})` : index;
    const from = typeOf(e.of);
    return from.kind === "text" ? `(Js.peekLetter ${of} ${at})` : from.kind === "list" && from.item.kind === "any" ? `(Js.peekAny ${of} ${at})` : from.kind === "list" && from.item.kind === "maybe" ? `(Js.peekIn ${of} ${at})` : `(Js.peek ${of} ${at})`;
  };

  const value = (e: Expression, names: Names = sameNames): string => {
    const of = (part: Expression): string => value(part, names);
    switch (e.kind) {
      case "int":
        return integer(e.value);
      case "bool":
        return String(e.value);
      case "text":
        return types.text(e.value);
      case "nothing":
        return e.type.kind === "any" ? `Js.Any.${e.value}` : `(Js.Maybe.${e.value} : ${types.name(e.type)})`;
      case "variable":
        return names(e.name);
      case "constant":
        return `Source.«${e.constant.id} =»`;
      case "operation":
        return PURE[e.operator](of(e.left), of(e.right));
      case "bits":
        return `(${BIT_NAMES[e.operator]} ${of(e.left)} ${of(e.right)})`;
      case "negate":
        return `(-${of(e.value)})`;
      case "absolute":
        return `(max ${of(e.value)} (-${of(e.value)}))`;
      case "least":
      case "greatest":
        return `(${e.kind === "least" ? "min" : "max"} ${of(e.left)} ${of(e.right)})`;
      case "length":
        return `(${of(e.of)}.size : Int)`;
      case "item":
        return `${of(e.of)}[${of(e.index)}.toNat]!`;
      case "letter":
        return `(#[${of(e.of)}[${of(e.index)}.toNat]!] : Js.Str)`;
      case "peek":
        return peek(e, names);
      case "field":
        return `${of(e.of)}.${fieldName(e.name)}`;
      case "record":
        return e.type.kind === "record" ? types.make(e.type, (field) => of(e.fields.find((own) => own.name === field.name)?.value ?? { kind: "nothing", value: "undefined", type: field.type })) : "";
      case "table":
        return e.entries.reduce((table, entry) => `(${table}.put ${of(entry.key)} ${of(entry.value)})`, e.over === null ? `(Js.Table.empty : ${types.name(e.type)})` : of(e.over));
      case "entry": {
        const from = typeOf(e.of);
        const item = from.kind === "table" ? from.item.kind : "never";
        return `(${of(e.of)}.${item === "any" ? "getAny" : item === "maybe" ? "getIn" : "get"} ${of(e.key)})`;
      }
      case "wrap":
        return `(Js.Maybe.value ${of(e.value)})`;
      case "as":
      case "cast":
      case "codes":
        return of("value" in e ? e.value : e.of);
      case "convert":
        return convert(of(e.value), typeOf(e.value), e.type);
      case "unwrap":
        return typeOf(e.value).kind === "any" ? `${of(e.value)}.${e.type.kind === "text" ? "textOf" : e.type.kind === "int" ? "wholeOf" : "boolOf"}` : `${of(e.value)}.val`;
      case "choose":
        return `(if ${truth(e.test, names)} then ${of(e.yes)} else ${of(e.no)})`;
      case "list":
        return `(#[${e.items.map(of).join(", ")}] : ${types.name(e.type)})`;
      case "concat":
        return e.right.kind === "list" && e.right.items.length === 1 && e.right.items[0] !== undefined ? `(${of(e.left)}.push ${of(e.right.items[0])})` : `(${of(e.left)} ++ ${of(e.right)})`;
      case "slice":
        return `(Js.${e.swaps ? "substring" : "slice"} ${of(e.of)} ${of(e.from)} ${e.to === null ? `(${of(e.of)}.size : Int)` : of(e.to)})`;
      case "position":
        return `(Js.${e.last ? "lastPosition" : "position"} ${of(e.of)} ${of(e.part)})`;
      case "split":
      case "joined":
        return `(Js.${e.kind} ${of(e.of)} ${of(e.by)})`;
      case "show":
        return `(Js.showInt ${of(e.value)})`;
      case "hidden":
        return e.type.kind === "text" ? `(Js.hiddenText ${String(e.hidden.id)} ${of(e.value)}).val` : `(Js.hiddenTest ${String(e.hidden.id)} ${of(e.value)})`;
      case "sum":
        return `${of(e.of)}.sum`;
      case "map":
        return `(${of(e.of)}.map (fun ${e.item.name} => ${of(e.body)}))`;
      case "filter":
        return `(${of(e.of)}.filter (fun ${e.item.name} => decide ${truth(e.body, names)}))`;
      case "find":
      case "findIndex":
        return `(Js.${e.kind} (fun ${e.item.name} => decide ${truth(e.body, names)}) ${of(e.of)})`;
      case "call":
        throw new Error("a call has no value of its own in a rule");
      default:
        return `(decide ${truth(e, names)})`;
    }
  };

  const starts = (text: string, part: string): string => both(Array.from({ length: part.length }, (_, i) => `(${text}[${String(i)}]? = Option.some ${integer(part.charCodeAt(i))})`));
  const ends = (text: string, part: string): string => both([`(${String(part.length)} ≤ ${text}.size)`, ...Array.from({ length: part.length }, (_, i) => `(${text}[${text}.size - ${String(part.length - i)}]? = Option.some ${integer(part.charCodeAt(i))})`)]);

  const truth = (e: Expression, names: Names = sameNames): string => {
    const of = (part: Expression): string => value(part, names);
    switch (e.kind) {
      case "bool":
        return e.value ? "True" : "False";
      case "not":
        return `(¬${truth(e.value, names)})`;
      case "and":
        return `(${truth(e.left, names)} ∧ ${truth(e.right, names)})`;
      case "or":
        return `(${truth(e.left, names)} ∨ ${truth(e.right, names)})`;
      case "compare":
        return `(${of(e.left)} ${SIGNS[e.operator]} ${of(e.right)})`;
      case "same": {
        const type = typeOf(e.left);
        return type.kind === "bool" ? `(${truth(e.left, names)} ↔ ${truth(e.right, names)})` : alike(type, of(e.left), of(e.right));
      }
      case "missing": {
        const text = of(e.value);
        const holder = typeOf(e.value).kind === "any" ? "Js.Any" : "Js.Maybe";
        return e.which === "either" && holder === "Js.Maybe" ? `(¬${text}.here = true)` : e.which === "either" ? `(${text} = ${holder}.null ∨ ${text} = ${holder}.undefined)` : `(${text} = ${holder}.${e.which})`;
      }
      case "typeof":
        return TESTS[e.word]?.(of(e.value)) ?? "False";
      case "starts":
        return e.part.kind === "text" && e.part.value.length <= 16 ? starts(of(e.of), e.part.value) : `(Js.starts ${of(e.of)} ${of(e.part)} = true)`;
      case "ends":
        return e.part.kind === "text" && e.part.value.length <= 16 ? ends(of(e.of), e.part.value) : `(Js.ends ${of(e.of)} ${of(e.part)} = true)`;
      case "contains":
        return e.part.kind === "text" && e.part.value.length === 1 ? `(¬Js.All (fun c => c ≠ ${integer(e.part.value.charCodeAt(0))}) ${of(e.of)})` : `(Js.position ${of(e.of)} ${of(e.part)} ≠ -1)`;
      case "includes":
        return `(${of(e.value)} ∈ ${of(e.of)})`;
      case "every":
        return `(Js.All (fun ${e.item.name} => ${truth(e.body, names)}) ${of(e.of)})`;
      case "some":
        return `(¬Js.All (fun ${e.item.name} => ¬${truth(e.body, names)}) ${of(e.of)})`;
      case "choose":
        return `((${truth(e.test, names)} ∧ ${truth(e.yes, names)}) ∨ (¬${truth(e.test, names)} ∧ ${truth(e.no, names)}))`;
      default:
        return `(${of(e)} = true)`;
    }
  };

  const obligations = (e: Expression, names: Names = sameNames, exact = false): Obligation[] => {
    const of = (part: Expression): string => value(part, names);
    const own = (part: Expression): Obligation[] => obligations(part, names, exact);
    const when = (test: string, parts: Obligation[]): Obligation[] => parts.map((part) => ({ ...part, text: `(${test} → ${part.text})` }));
    const need = (goal: Obligation["goal"], at: number, text: string): Obligation => ({ goal, at, text });
    switch (e.kind) {
      case "int":
      case "bool":
      case "text":
      case "nothing":
      case "variable":
      case "constant":
        return [];
      case "operation":
        return [...own(e.left), ...own(e.right), ...(DIVIDES.has(e.operator) ? [need("zero", e.at, `(${of(e.right)} ≠ 0)`)] : []), ...(exact ? [need("exact", e.at, `(Js.IsInt ${of(e)})`)] : [])];
      case "item":
      case "letter":
        return [...own(e.of), ...own(e.index), need("inside", e.at, `(0 ≤ ${of(e.index)} ∧ ${of(e.index)} < ${of(e.of)}.size)`)];
      case "unwrap":
        return [...own(e.value), need("present", e.at, typeOf(e.value).kind === "any" ? (TESTS[e.type.kind === "text" ? "string" : e.type.kind === "int" ? "whole" : "boolean"]?.(of(e.value)) ?? "False") : `(${of(e.value)}.here = true)`)];
      case "cast":
        return [...own(e.value), ...(e.type.kind === "text" && e.type.values === null ? [`(${of(e.value)} ≠ ${types.text("__proto__")})`] : types.fact(e.type, of(e.value))).map((text) => need("cast", e.at, text))];
      case "entry": {
        const key = plainKey(e, names);
        return [...own(e.of), ...own(e.key), ...(key === null ? [] : [need("inherited", e.at, key)])];
      }
      case "and":
        return [...own(e.left), ...when(truth(e.left, names), own(e.right))];
      case "or":
        return [...own(e.left), ...when(`¬${truth(e.left, names)}`, own(e.right))];
      case "choose":
        return [...own(e.test), ...when(truth(e.test, names), own(e.yes)), ...when(`¬${truth(e.test, names)}`, own(e.no))];
      case "every":
      case "some":
      case "map":
      case "filter":
      case "find":
      case "findIndex": {
        const inner = own(e.body);
        return [...own(e.of), ...(inner.length === 0 ? [] : [need("each", e.at, `(Js.All (fun ${e.item.name} => ${both(inner.map((part) => part.text))}) ${of(e.of)})`)])];
      }
      case "record":
        return e.fields.flatMap((field) => own(field.value));
      case "table":
        return [...(e.over === null ? [] : own(e.over)), ...e.entries.flatMap((entry) => [...own(entry.key), ...own(entry.value)])];
      case "list":
        return e.items.flatMap(own);
      case "slice":
        return [...own(e.of), ...own(e.from), ...(e.to === null ? [] : own(e.to))];
      case "peek":
        return [...own(e.of), ...own(e.index)];
      case "starts":
      case "ends":
      case "contains":
      case "position":
        return [...own(e.of), ...own(e.part)];
      case "split":
      case "joined":
        return [...own(e.of), ...own(e.by)];
      case "includes":
        return [...own(e.of), ...own(e.value)];
      case "length":
      case "field":
      case "codes":
      case "sum":
        return own(e.of);
      case "bits":
      case "least":
      case "greatest":
      case "compare":
      case "same":
      case "concat":
        return [...own(e.left), ...own(e.right)];
      case "call":
        return e.values.flatMap(own);
      default:
        return own(e.value);
    }
  };

  const needs = (e: Expression, names: Names = sameNames, exact = false): string[] => obligations(e, names, exact).map((part) => part.text);
  const holds = (e: Expression, names: Names = sameNames): string => both([...needs(e, names), truth(e, names)]);
  const fails = (e: Expression, names: Names = sameNames): string => both([...needs(e, names), `(¬${truth(e, names)})`]);
  const allows = (e: Expression, names: Names = sameNames): string => {
    const required = needs(e, names);
    return required.length === 0 ? truth(e, names) : `(${both(required)} → ${truth(e, names)})`;
  };

  return { value, truth, obligations, needs, holds, fails, allows, plainKey };
};
