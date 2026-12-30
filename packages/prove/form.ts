/**
 * @file The internal form of a function and its theorems: what the reader
 * writes, and what the quick test and the Lean writer read.
 */

/** The types a proven function can use. */
export type Type = "int" | "bool" | "ints" | "bools";

/** A point in a file a report can name. */
export interface Place {
  file: string;
  line: number;
  column: number;
  text: string;
}

/** The whole-number operations; `at` indexes `Unit.places`. */
export type Operator = "add" | "sub" | "mul" | "idiv" | "rem";

/** The ways to compare two whole numbers. */
export type Comparison = "<" | "<=" | ">" | ">=" | "===" | "!==";

/** An expression of a function or, with the last group, of a rule. */
export type Expression =
  | { kind: "int"; value: number }
  | { kind: "bool"; value: boolean }
  | { kind: "variable"; name: string; type: Type }
  | { kind: "operation"; operator: Operator; at: number; left: Expression; right: Expression }
  | { kind: "negate"; value: Expression }
  | { kind: "absolute"; value: Expression }
  | { kind: "least" | "greatest"; left: Expression; right: Expression }
  | { kind: "length"; at: number; array: Expression }
  | { kind: "item"; at: number; array: Expression; index: Expression; type: Type }
  | { kind: "compare"; operator: Comparison; left: Expression; right: Expression }
  | { kind: "same"; left: Expression; right: Expression }
  | { kind: "not"; value: Expression }
  | { kind: "and" | "or"; left: Expression; right: Expression }
  | { kind: "choose"; test: Expression; yes: Expression; no: Expression; type: Type }
  | { kind: "list"; items: Expression[]; type: Type }
  | { kind: "sum"; array: Expression }
  | { kind: "every" | "some"; array: Expression; item: string; itemType: Type; body: Expression }
  | { kind: "includes"; array: Expression; value: Expression };

/** A variable: its name in Lean, unique in its function, and its type. */
export interface Variable {
  name: string;
  source: string;
  type: Type;
}

/** The facts a loop keeps that the tool finds by itself: how far a counter or a length moves in `turns` turns. */
export interface Growth {
  variable: Variable;
  least: number;
  most: number;
}

/** A counting loop, or one over an array's items. */
export interface Loop {
  kind: "loop";
  at: number;
  number: number;
  variable: Variable;
  over: { kind: "up" | "down"; from: Expression; to: Expression } | { kind: "items"; array: Expression };
  state: Variable[];
  growth: Growth[];
  scope: Map<string, Variable>;
  returns: boolean;
  invariants: Array<{ at: number; claim: Expression }>;
  body: Statement[];
}

/** A statement of a function's body. */
export type Statement =
  | { kind: "assign"; variable: Variable; value: Expression; declares: boolean }
  | { kind: "push"; variable: Variable; value: Expression }
  | { kind: "put"; variable: Variable; at: number; index: Expression; value: Expression }
  | { kind: "if"; test: Expression; yes: Statement[]; no: Statement[] }
  | { kind: "return"; value: Expression }
  | Loop;

/** A function to prove. */
export interface Fn {
  name: string;
  at: number;
  parameters: Variable[];
  result: Type;
  requires: Expression[];
  body: Statement[];
  loops: Loop[];
}

/** A step of a theorem, in order: a call whose result later steps use, or a condition the inputs meet. */
export type Step = { kind: "call"; fn: Fn; values: Expression[]; result: Variable } | { kind: "given"; condition: Expression };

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

/** One source file with its proof file. */
export interface Unit {
  source: string;
  proof: string | null;
  places: Place[];
  functions: Fn[];
  theorems: Theorem[];
  refused: Refused[];
}
