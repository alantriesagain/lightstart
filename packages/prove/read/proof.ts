/**
 * @file Reads a proof file: its theorems, its loop invariants and the small
 * helper functions they share.
 */

import ts from "typescript";
import type { Expression, Fn, Refused, Step, Theorem, Variable } from "../form.ts";
import { Refusal, bare, expectType, readExpression } from "./expression.ts";
import type { Reading } from "./expression.ts";
import { createNames, isPlainName } from "./names.ts";
import { readType, readsOf } from "./source.ts";
import type { Parsed } from "./source.ts";

const calleeOf = (node: ts.Node, parsed: Parsed): { call: ts.CallExpression; name: string } | null => {
  if (!ts.isExpressionStatement(node)) return null;
  const call = bare(node.expression);
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return null;
  const name = parsed.imports.get(call.expression.text);
  return name === undefined ? null : { call, name };
};

/** The functions a proof file imports from its source, by the name it gives them. */
export const readSubjects = (parsed: Parsed, sourceFile: string): Map<string, string> => {
  const subjects = new Map<string, string>();
  for (const statement of parsed.tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== `./${sourceFile}`) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) subjects.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return subjects;
};

/** Reads every theorem and invariant of `parsed`; what cannot be read lands in `refused`. */
export const readProof = (parsed: Parsed, subjects: Map<string, string>, functions: Fn[], refused: Refused[]): Theorem[] => {
  const helpers = new Map<string, ts.ArrowFunction>();
  const theorems: Theorem[] = [];
  const titles = new Set<string>();

  const readHelper = (node: ts.CallExpression, name: string, reading: Reading, depth: number, call: NonNullable<Reading["call"]>): Expression | undefined => {
    const helper = helpers.get(name);
    if (helper === undefined) return undefined;
    if (depth > 20) throw new Refusal(node, `\`${name}\` calls itself, which a rule cannot do`);
    if (ts.isBlock(helper.body)) throw new Refusal(helper, "a helper must be a single expression");
    if (helper.parameters.length !== node.arguments.length) throw new Refusal(node, `\`${name}\` takes ${String(helper.parameters.length)} values`);
    const values = new Map<string, Expression>();
    helper.parameters.forEach((parameter, i) => {
      const argument = node.arguments[i];
      if (!ts.isIdentifier(parameter.name) || argument === undefined) throw new Refusal(parameter, "a helper's parameter must be a plain name");
      values.set(parameter.name.text, expectType(readExpression(argument, reading), readType(parameter.type, parameter), helper));
    });
    return readExpression(helper.body, { ...reading, call, lookup: (source) => values.get(source) });
  };

  const readTheorem = (call: ts.CallExpression): Theorem => {
    const [title, claim] = call.arguments;
    if (title === undefined || !ts.isStringLiteralLike(title) || claim === undefined || !ts.isArrowFunction(claim) || call.arguments.length !== 2) throw new Refusal(call, "a theorem is written theorem(\"its name\", (value: Int) => ...)");
    if (titles.has(title.text)) throw new Refusal(title, "another theorem has this name");
    titles.add(title.text);
    const at = parsed.place(title);
    const nameFor = createNames();
    const known = new Map<string, Expression>();
    const steps: Step[] = [];
    const parameters = claim.parameters.map((parameter): Variable => {
      if (!ts.isIdentifier(parameter.name) || !isPlainName(parameter.name.text) || parameter.questionToken !== undefined || parameter.initializer !== undefined || parameter.dotDotDotToken !== undefined) throw new Refusal(parameter, "a theorem's value must be a plain name with a type");
      const variable: Variable = { name: nameFor(parameter.name.text), source: parameter.name.text, type: readType(parameter.type, parameter) };
      known.set(variable.source, { kind: "variable", name: variable.name, type: variable.type });
      return variable;
    });
    const top = (source: string): Expression | undefined => known.get(source);
    const fixed = new Set(parameters.map((parameter) => parameter.name));

    const callAt = (depth: number): NonNullable<Reading["call"]> => (node, name, reading) => {
      const helped = readHelper(node, name, reading, depth, callAt(depth + 1));
      if (helped !== undefined) return helped;
      const subject = subjects.get(name);
      if (subject === undefined) return undefined;
      const fn = functions.find((f) => f.name === subject);
      if (fn === undefined) throw new Refusal(node, `\`${subject}\` could not be read, so nothing can be proven about it`);
      if (node.arguments.length !== fn.parameters.length) throw new Refusal(node, `\`${name}\` takes ${String(fn.parameters.length)} values`);
      const values = node.arguments.map((argument, i) => expectType(readExpression(argument, reading), fn.parameters[i]?.type ?? "int", argument));
      if (values.flatMap(readsOf).some((read) => !fixed.has(read.name))) throw new Refusal(node, `\`${name}\` cannot be called with the item of an \`every\` or \`some\``);
      const result: Variable = { name: nameFor(name), source: name, type: fn.result };
      fixed.add(result.name);
      steps.push({ kind: "call", fn, values, result });
      return { kind: "variable", name: result.name, type: result.type };
    };
    const reading: Reading = { rule: true, lookup: top, place: parsed.place, name: nameFor, imports: parsed.imports, call: callAt(0) };

    const done = (value: Expression, node: ts.Node): Theorem => {
      if (!steps.some((s) => s.kind === "call")) throw new Refusal(call, "this theorem calls no function of the source file");
      return { title: title.text, at, parameters, steps, claim: expectType(value, "bool", node) };
    };
    if (!ts.isBlock(claim.body)) return done(readExpression(claim.body, reading), claim.body);
    for (const [i, statement] of claim.body.statements.entries()) {
      const library = calleeOf(statement, parsed);
      if (library?.name === "given") {
        const [condition] = library.call.arguments;
        if (condition === undefined || library.call.arguments.length !== 1) throw new Refusal(statement, "`given` takes one condition");
        const value = expectType(readExpression(condition, reading), "bool", condition);
        steps.push({ kind: "given", condition: value });
      } else if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) throw new Refusal(declaration, "a theorem's constant must be a plain name with a value");
          const value = readExpression(declaration.initializer, reading);
          if (declaration.type !== undefined) expectType(value, readType(declaration.type, declaration), declaration.initializer);
          known.set(declaration.name.text, value);
        }
      } else if (ts.isReturnStatement(statement) && statement.expression !== undefined && i === claim.body.statements.length - 1) return done(readExpression(statement.expression, reading), statement);
      else throw new Refusal(statement, "a theorem can hold `const`, `given(...)` and one `return` at the end");
    }
    throw new Refusal(claim, "a theorem must return what it claims");
  };

  const readInvariant = (call: ts.CallExpression): void => {
    const [subject, position, claim] = call.arguments;
    if (subject === undefined || !ts.isIdentifier(subject) || position === undefined || !ts.isNumericLiteral(position) || claim === undefined || !ts.isArrowFunction(claim) || ts.isBlock(claim.body) || call.arguments.length !== 3) throw new Refusal(call, "an invariant is written invariant(fn, 1, (value: Int) => ...)");
    const source = subjects.get(subject.text);
    if (source === undefined) throw new Refusal(subject, `\`${subject.text}\` is not imported from the source file`);
    const fn = functions.find((f) => f.name === source);
    if (fn === undefined) throw new Refusal(subject, `\`${source}\` could not be read, so nothing can be proven about it`);
    const loop = fn.loops[Number(position.text) - 1];
    if (loop === undefined) throw new Refusal(position, `\`${source}\` has ${fn.loops.length === 0 ? "no loop" : `${String(fn.loops.length)} loop${fn.loops.length === 1 ? "" : "s"}`}`);
    const known = new Map<string, Expression>();
    for (const parameter of claim.parameters) {
      if (!ts.isIdentifier(parameter.name)) throw new Refusal(parameter, "an invariant's value must be a plain name");
      const variable = loop.scope.get(parameter.name.text);
      if (variable === undefined) throw new Refusal(parameter, `\`${source}\` has no variable \`${parameter.name.text}\` around this loop`);
      if (variable === loop.variable && loop.over.kind === "items") throw new Refusal(parameter, `\`${parameter.name.text}\` has a value only during a turn; an invariant is about the moments between turns`);
      const type = readType(parameter.type, parameter);
      if (type !== variable.type) throw new Refusal(parameter, `\`${parameter.name.text}\` has another type in \`${source}\``);
      known.set(parameter.name.text, { kind: "variable", name: variable.name, type });
    }
    const nameFor = createNames();
    const at = parsed.place(claim.body);
    const helper = (depth: number): NonNullable<Reading["call"]> => (node, name, reading) => readHelper(node, name, reading, depth, helper(depth + 1));
    const reading: Reading = { rule: true, lookup: (name) => known.get(name), place: parsed.place, name: (name) => `${nameFor(name)}'${String(loop.number)}`, imports: parsed.imports, call: helper(0) };
    loop.invariants.push({ at, claim: expectType(readExpression(claim.body, reading), "bool", claim.body) });
  };

  for (const statement of parsed.tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined && ts.isArrowFunction(declaration.initializer)) helpers.set(declaration.name.text, declaration.initializer);
  }
  for (const statement of parsed.tree.statements) {
    const library = calleeOf(statement, parsed);
    const known = library?.name === "theorem" || library?.name === "invariant";
    if (ts.isImportDeclaration(statement) || ts.isVariableStatement(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isEmptyStatement(statement)) continue;
    const title = library?.call.arguments[0];
    const name = title !== undefined && ts.isStringLiteralLike(title) ? title.text : (library?.name ?? "proof file");
    try {
      if (!known || library === null) throw new Refusal(statement, "a proof file holds only imports, helper functions, theorems and invariants");
      if (library.name === "theorem") theorems.push(readTheorem(library.call));
      else readInvariant(library.call);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const tree = error.node.getSourceFile() as ts.SourceFile | undefined;
      refused.push({ name, at: parsed.place(tree === parsed.tree ? error.node : statement), reason: error.message });
    }
  }
  return theorems;
};
