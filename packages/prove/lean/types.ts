/** @file Writes types for Lean: what holds a value of each, and what each says about its values. */

import type { Field, Type, TypeOf, Value } from "../form.ts";
import { shapeOf } from "../read/types.ts";

/** A whole number as Lean writes it. */
export const integer = (value: number | bigint): string => `(${String(value)} : Int)`;

/** A string as its 16-bit units. */
export const units = (value: string): string => `(#[${Array.from({ length: value.length }, (_, i) => String(value.charCodeAt(i))).join(", ")}] : Js.Str)`;

const KEYS = 2305843009213693951n;

/** The name of a record's field in Lean, where no field can clash with what Lean itself defines. */
export const fieldName = (name: string): string => `f_${name.replace(/[^A-Za-z0-9]/g, (letter) => (letter === "_" ? "__" : `_${letter.charCodeAt(0).toString(16)}_`))}`;

/** How many units a string may have to be written out where it stands. */
const SHORT = 4;

/** The records a Lean file needs, each written once. */
export interface Types {
  /** What Lean calls `type`. */
  name: (type: Type) => string;
  /** The predicate that every value of `type` satisfies. */
  predicate: (type: Type) => string;
  /** What `type` says about the value `text`, if anything. */
  fact: (type: Type, text: string) => string[];
  /** A record of `type` from the text of each of its fields. */
  make: (type: TypeOf<"record">, value: (field: Field) => string) => string;
  /** The definitions written so far. */
  lines: string[];
  /** A value as Lean writes it. */
  write: (value: Value, type: Type) => string;
  /** A string as Lean writes it. A long one gets a name of its own, with what a proof usually needs to know of it. */
  text: (value: string) => string;
}

/** How many fields a record may have for Lean to be told how to compare two of them, which takes it long. */
const COMPARED = 12;

/**
 * Makes an empty set of types. `kept` names the only fields the file needs: a
 * function that reads three fields of a large object is proven without the rest.
 */
export const createTypes = (kept: Set<string> | null = null): Types => {
  const fieldsOf = (type: TypeOf<"record">): Field[] => (kept === null || type.tuple ? type.fields : type.fields.filter((field) => kept.has(field.name)));
  const lines: string[] = [];
  const shapes = new Map<string, string>();
  const predicates = new Map<string, string>();
  const taken = new Map<string, number>();
  const unique = (name: string): string => {
    const count = (taken.get(name) ?? 0) + 1;
    taken.set(name, count);
    return count === 1 ? name : `${name}'${String(count)}`;
  };

  const texts = new Map<string, string>();
  const text = (value: string): string => {
    if (value.length <= SHORT) return units(value);
    const known = texts.get(value);
    if (known !== undefined) return known;
    const own = `Text.t${String(texts.size + 1)}`;
    texts.set(value, own);
    const code = Array.from(value.split("").entries()).reduceRight((all, [, letter]) => all * 65536n + BigInt(letter.charCodeAt(0)), 0n);
    const words = JSON.stringify(value).replaceAll("-/", "- /");
    lines.push(
      `/-- ${words.length > 80 ? `${words.slice(0, 77)}...` : words} -/`,
      `@[js_text] def ${own} : Js.Str := Js.text ${String(value.length)} ${String(code)}`,
      `theorem ${own}_is : Js.IsText ${own} ∧ ${own}.size = ${String(value.length)} ∧ Js.key ${own} = ${String(code % KEYS)} := Js.text_facts _ _ _ (by decide +kernel)`,
      `grind_pattern ${own}_is => ${own}`,
      "",
    );
    return own;
  };

  const isHeavy = (type: Type): boolean => type.kind === "table" || (type.kind === "record" ? fieldsOf(type).length > COMPARED || fieldsOf(type).some((field) => isHeavy(field.type)) : type.kind === "maybe" ? isHeavy(type.of) : type.kind === "list" && isHeavy(type.item));

  const name = (type: Type): string => {
    switch (type.kind) {
      case "int":
        return "Int";
      case "bool":
        return "Bool";
      case "text":
        return "Js.Str";
      case "list":
        return `(Array ${name(type.item)})`;
      case "maybe":
        return `(Js.Maybe ${name(type.of)})`;
      case "table":
        return `(Js.Table ${name(type.item)})`;
      case "any":
        return "Js.Any";
      case "never":
        return "Unit";
      case "record": {
        const shape = shapeOf(type);
        const known = shapes.get(shape);
        if (known !== undefined) return known;
        const fields = fieldsOf(type).map((field) => `  ${fieldName(field.name)} : ${name(field.type)}`);
        const own = `T.«${unique(type.name === "" ? (type.tuple ? "Tuple" : "Object") : type.name)}»`;
        shapes.set(shape, own);
        lines.push(`structure ${own} where`, "  make ::", ...fields, `  deriving ${isHeavy(type) ? "" : "DecidableEq, "}Inhabited`, "");
        return own;
      }
    }
  };

  const predicate = (type: Type): string => {
    switch (type.kind) {
      case "int":
        if (type.range !== undefined) return `(Js.IsWithin ${integer(type.range[0])} ${integer(type.range[1])})`;
        return type.values === null ? "Js.IsInt" : `(Js.OneOf [${type.values.map(integer).join(", ")}])`;
      case "text":
        return type.values === null ? "Js.IsText" : `(Js.OneOf [${type.values.map(text).join(", ")}])`;
      case "bool":
      case "never":
        return "Js.Whatever";
      case "list":
        return `(Js.All ${predicate(type.item)})`;
      case "maybe":
        return `(Js.Maybe.Is ${String(type.null)} ${String(type.undefined)} ${predicate(type.of)})`;
      case "table":
        return `(Js.Table.Is ${predicate(type.item)})`;
      case "any":
        return "Js.Any.Is";
      case "record": {
        const key = JSON.stringify([type.tuple, type.fields]);
        const known = predicates.get(key);
        if (known !== undefined) return known;
        const holder = name(type);
        const facts = fieldsOf(type).flatMap((field) => fact(field.type, `x.${fieldName(field.name)}`));
        const own = `Is.${holder.slice(2, -1)}${unique(`is ${holder}`).slice(`is ${holder}`.length).replace("'", " rule ")}»`;
        predicates.set(key, own);
        lines.push(`@[grind, js_is] def ${own} (x : ${holder}) : Prop := ${facts.length === 0 ? "True" : facts.join(" ∧ ")}`, "");
        return own;
      }
    }
  };

  const fact = (type: Type, text: string): string[] => {
    const own = predicate(type);
    return own === "Js.Whatever" ? [] : [`(${own} ${text})`];
  };

  const make = (type: TypeOf<"record">, value: (field: Field) => string): string => {
    const values = fieldsOf(type).map(value);
    return `(${name(type)}.make${values.map((own) => ` ${own}`).join("")})`;
  };

  const write = (value: Value, type: Type): string => {
    if (type.kind === "maybe") return value === null || value === undefined ? `(Js.Maybe.${String(value)} : ${name(type)})` : `(Js.Maybe.value ${write(value, type.of)})`;
    if (typeof value === "bigint") return integer(value);
    if (typeof value === "string") return text(value);
    if (Array.isArray(value) && type.kind === "list") return `(#[${value.map((item) => write(item, type.item)).join(", ")}] : ${name(type)})`;
    if (value instanceof Map && type.kind === "table") return [...value].reduce((table, [key, item]) => `(${table}.put ${text(key)} ${write(item, type.item)})`, `(Js.Table.empty : ${name(type)})`);
    if (type.kind === "record") return make(type, (field) => write(Array.isArray(value) ? value[Number(field.name)] : (value as Record<string, Value>)[field.name], field.type));
    return String(value);
  };

  return { name, predicate, fact, make, lines, write, text };
};
