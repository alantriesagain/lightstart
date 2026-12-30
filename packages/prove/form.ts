/**
 * @file The internal form of a function and its theorems: what the reader
 * writes, and what the quick test and the Lean writer read.
 */

/** A field of a record, by its name in the source. */
export interface Field {
  name: string;
  type: Type;
}

/** The types a proven function can use. */
export type Type =
  /** `range` holds the least and the most, for the items of a typed array. */
  | { kind: "int"; values: number[] | null; range?: [number, number] }
  | { kind: "bool" }
  | { kind: "text"; values: string[] | null }
  /** `typed` marks an array such as Uint8Array, which has other methods and drops what does not fit. */
  | { kind: "list"; item: Type; typed?: true }
  | { kind: "maybe"; of: Type; null: boolean; undefined: boolean }
  /** `closed` names the fields the source has and the tool cannot read, with the reason. */
  | { kind: "record"; name: string; tuple: boolean; fields: Field[]; closed: Map<string, string> }
  | { kind: "table"; item: Type }
  /** `whole` tries no decimal for a value the survey takes for a whole number. */
  | { kind: "any"; whole?: true }
  | { kind: "never" };

/** The kinds of `Type`, for a type that is always one of them. */
export type TypeOf<Kind extends Type["kind"]> = Extract<Type, { kind: Kind }>;

export const INT: Type = { kind: "int", values: null };
export const BOOL: Type = { kind: "bool" };
export const TEXT: Type = { kind: "text", values: null };
export const ANY: Type = { kind: "any" };
export const NEVER: Type = { kind: "never" };

/** A point in a file a report can name. */
export interface Place {
  file: string;
  line: number;
  column: number;
  text: string;
}

/** The whole-number operations that can go wrong; `at` indexes `Unit.places`. */
export type Operator = "add" | "sub" | "mul" | "idiv" | "ceil" | "trunc" | "rem";

/** The operations on 32-bit numbers, which always have an exact answer. */
export type BitOperator = "bitand" | "bitor" | "bitxor" | "shl" | "shr" | "ushr" | "imul";

/** The ways to compare two whole numbers. */
export type Comparison = "<" | "<=" | ">" | ">=" | "===" | "!==";

/** A function of JavaScript whose answer a proof knows nothing about but its type. */
export interface Hidden {
  id: number;
  source: string;
  run: (value: string) => string | boolean;
}

/** An expression of a function or, with the last group, of a rule. */
export type Expression =
  | { kind: "int"; value: number }
  | { kind: "bool"; value: boolean }
  | { kind: "text"; value: string }
  | { kind: "nothing"; value: "null" | "undefined"; type: Type }
  | { kind: "variable"; name: string; type: Type }
  | { kind: "constant"; constant: Constant; type: Type }
  | { kind: "operation"; operator: Operator; at: number; left: Expression; right: Expression }
  | { kind: "bits"; operator: BitOperator; left: Expression; right: Expression }
  | { kind: "negate"; value: Expression }
  | { kind: "absolute"; value: Expression }
  | { kind: "least" | "greatest"; left: Expression; right: Expression }
  | { kind: "length"; of: Expression }
  | { kind: "item"; at: number; of: Expression; index: Expression; type: Type }
  | { kind: "letter"; at: number; of: Expression; index: Expression }
  /** `list[i]` or `text[i]` where the code allows it to be undefined; `back` counts a negative index from the end. */
  | { kind: "peek"; of: Expression; index: Expression; back: boolean; type: Type }
  | { kind: "field"; of: Expression; name: string; type: Type }
  | { kind: "record"; fields: Array<{ name: string; value: Expression }>; type: Type }
  | { kind: "table"; entries: Array<{ key: Expression; value: Expression }>; over: Expression | null; type: Type }
  | { kind: "entry"; at: number; of: Expression; key: Expression; own: boolean; type: Type }
  | { kind: "wrap"; value: Expression; type: Type }
  | { kind: "unwrap"; at: number; value: Expression; type: Type }
  | { kind: "as"; value: Expression; type: Type }
  | { kind: "cast"; at: number; value: Expression; type: Type }
  | { kind: "convert"; value: Expression; type: Type }
  | { kind: "missing"; value: Expression; which: "null" | "undefined" | "either" }
  | { kind: "typeof"; value: Expression; word: string }
  | { kind: "compare"; operator: Comparison; left: Expression; right: Expression }
  | { kind: "same"; left: Expression; right: Expression }
  | { kind: "not"; value: Expression }
  | { kind: "and" | "or"; left: Expression; right: Expression }
  | { kind: "choose"; test: Expression; yes: Expression; no: Expression; type: Type }
  | { kind: "list"; items: Expression[]; type: Type }
  | { kind: "concat"; left: Expression; right: Expression; type: Type }
  | { kind: "slice"; of: Expression; from: Expression; to: Expression | null; swaps: boolean; type: Type }
  | { kind: "starts" | "ends" | "contains"; of: Expression; part: Expression }
  | { kind: "position"; of: Expression; part: Expression; last: boolean }
  | { kind: "show"; value: Expression }
  | { kind: "split"; of: Expression; by: Expression; type: Type }
  | { kind: "joined"; of: Expression; by: Expression }
  | { kind: "hidden"; hidden: Hidden; value: Expression; type: Type }
  | { kind: "includes"; of: Expression; value: Expression }
  | { kind: "every" | "some"; at: number; of: Expression; item: Variable; body: Expression }
  | { kind: "map" | "filter" | "find" | "findIndex"; at: number; of: Expression; item: Variable; body: Expression; type: Type }
  | { kind: "call"; at: number; fn: Fn; values: Expression[] }
  | { kind: "codes"; of: Expression }
  | { kind: "sum"; of: Expression };

/** A variable: its name in Lean, unique in its function, and its type. */
export interface Variable {
  name: string;
  source: string;
  type: Type;
}

/** A constant of a file, with the value its text gives. */
export interface Constant {
  id: string;
  type: Type;
  value: Value;
}

/** A value of the internal form: a whole number is a bigint, and a table a Map. */
export type Value = bigint | boolean | string | null | undefined | number | Value[] | Map<string, Value> | { [field: string]: Value };

/** The facts a loop keeps that the tool finds by itself: how far a counter or a length moves in `turns` turns. */
export interface Growth {
  variable: Variable;
  least: number;
  most: number;
}

/** A loop: over whole numbers, or for as long as a test is true. */
export interface Loop {
  kind: "loop";
  at: number;
  number: number;
  over: { kind: "up" | "down"; variable: Variable; from: Expression; to: Expression } | { kind: "while"; test: Expression; measure: { at: number; value: Expression } };
  /** The variable an `of` loop names, which has a value only during a turn. */
  item: string | null;
  state: Variable[];
  growth: Growth[];
  /** Tests that end the loop, so that they were false in every turn before. */
  passed: Expression[];
  scope: Map<string, Variable>;
  exits: boolean;
  invariants: Array<{ at: number; claim: Expression }>;
  /** Facts guessed by watching the loop run, which Lean must prove like any other. */
  guesses: Expression[];
  body: Statement[];
}

/** A statement of a function's body. */
export type Statement =
  | { kind: "assign"; variable: Variable; value: Expression; declares: boolean }
  | { kind: "push"; variable: Variable; value: Expression }
  | { kind: "put"; variable: Variable; at: number; index: Expression; value: Expression }
  | { kind: "evaluate"; value: Expression }
  | { kind: "if"; test: Expression; yes: Statement[]; no: Statement[] }
  | { kind: "return"; value: Expression }
  | { kind: "throw"; at: number }
  | { kind: "break" }
  | { kind: "continue" }
  | Loop;

/** A function to prove, or one that such a function calls. */
export interface Fn {
  id: string;
  name: string;
  file: string;
  at: number;
  parameters: Variable[];
  result: Type;
  requires: Expression[];
  throws: boolean;
  /** Narrower types a survey takes the parameters to have, since the source states no limits. */
  assumed: Type[] | null;
  body: Statement[];
  loops: Loop[];
}

/** A step of a theorem, in order: a call whose result later steps use, or a condition the inputs meet. */
export type Step = { kind: "call"; fn: Fn; values: Expression[]; result: Variable; caught: boolean } | { kind: "given"; condition: Expression };

/** A theorem of a proof file. */
export interface Theorem {
  title: string;
  at: number;
  parameters: Variable[];
  steps: Step[];
  claim: Expression;
}

/** Something the tool will not prove, and why. */
export interface Refused {
  name: string;
  at: number;
  reason: string;
}

/** One source file with its proof file. `functions` has every function in the order they need each other, and `asked` the ones to prove. */
export interface Unit {
  source: string;
  proof: string | null;
  places: Place[];
  functions: Fn[];
  asked: Fn[];
  theorems: Theorem[];
  refused: Refused[];
  /** The facts found by the tool itself that Lean could not prove, by number; they are left out. */
  dropped: Set<number>;
}
