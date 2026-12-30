/**
 * @file Reads a proof file: its theorems, what it says about loops and the
 * small helper functions they share.
 */

import ts from "typescript";
import { BOOL, INT } from "../form.ts";
import type { Expression, Fn, Refused, Step, Theorem, Type, Variable } from "../form.ts";
import { bare, coerce, readExpression, readTest } from "./expression.ts";
import type { Reading } from "./expression.ts";
import { readsOf } from "./flow.ts";
import { createNames, isPlainName, markName } from "./names.ts";
import { Refusal } from "./project.ts";
import type { Parsed, Project } from "./project.ts";
import type { Source } from "./source.ts";
import { readType } from "./type.ts";
import { maybe, shapeOf } from "./types.ts";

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

const SAYS = new Set(["theorem", "invariant", "decreases"]);

/** Reads every theorem of `parsed` and what it says about loops; what cannot be read lands in `refused`. */
export const readProof = (project: Project, source: Source, parsed: Parsed, subjects: Map<string, string>, functions: Fn[], refused: Refused[]): Theorem[] => {
  const helpers = new Map<string, ts.ArrowFunction>();
  const theorems: Theorem[] = [];
  const titles = new Set<string>();
  const typeAt = (node: ts.TypeNode | undefined, at: ts.Node): Type => readType(node, at, { project, parsed, whole: true });

  const fnOf = (name: string, node: ts.Node): Fn | null => {
    const subject = subjects.get(name);
    if (subject === undefined) {
      const found = project.find(parsed, name, "value");
      return found === null || found.parsed === parsed ? null : source.read(found, node);
    }
    const fn = functions.find((f) => f.name === subject);
    if (fn === undefined) throw new Refusal(node, `\`${subject}\` could not be read, so nothing can be proven about it`);
    return fn;
  };

  const writeHelper = (node: ts.Node, name: string, values: Expression[], reading: Reading, depth: number, next: (depth: number) => Partial<Reading>): Expression | undefined => {
    const helper = helpers.get(name);
    if (helper === undefined) return undefined;
    if (depth > 20) throw new Refusal(node, `\`${name}\` calls itself, which a rule cannot do`);
    if (ts.isBlock(helper.body)) throw new Refusal(helper, "a helper must be a single expression");
    if (helper.parameters.length < values.length) throw new Refusal(node, `\`${name}\` takes ${String(helper.parameters.length)} values`);
    const known = new Map<string, Expression>();
    helper.parameters.forEach((parameter, i) => {
      const type = typeAt(parameter.type, parameter);
      const value = values[i] ?? (parameter.questionToken === undefined ? undefined : ({ kind: "nothing", value: "undefined", type: maybe(type, { undefined: true }) } satisfies Expression));
      if (!ts.isIdentifier(parameter.name) || value === undefined) throw new Refusal(node, `\`${name}\` takes ${String(helper.parameters.length)} values`);
      known.set(parameter.name.text, coerce(value, parameter.questionToken === undefined ? type : maybe(type, { undefined: true }), node, reading));
    });
    return readExpression(helper.body, { ...reading, ...next(depth + 1), lookup: (own) => known.get(own) });
  };

  /** A reading whose helpers are written out where they are called; `call` reads the rest. */
  const readingWith = (base: Omit<Reading, "call" | "inline">, call: Reading["call"], inline: Reading["inline"]): Reading => {
    const at = (depth: number): Pick<Reading, "call" | "inline"> => ({
      call: (node, name, own) =>
        helpers.has(name)
          ? writeHelper(
              node,
              name,
              node.arguments.map((argument) => readExpression(argument, own)),
              own,
              depth,
              at,
            )
          : call(node, name, own),
      inline: (node, name, values, own) => writeHelper(node, name, values, own, depth, at) ?? inline(node, name, values, own),
    });
    return { ...base, ...at(0) };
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
      const variable: Variable = { name: nameFor(parameter.name.text), source: parameter.name.text, type: typeAt(parameter.type, parameter) };
      known.set(variable.source, { kind: "variable", name: variable.name, type: variable.type });
      return variable;
    });
    const fixed = new Set(parameters.map((parameter) => parameter.name));
    const base = source.reading(parsed);

    const step = (node: ts.CallExpression, name: string, fn: Fn, own: Reading, caught: boolean): Expression => {
      if (node.arguments.length > fn.parameters.length) throw new Refusal(node, `\`${name}\` takes ${String(fn.parameters.length)} values`);
      const values = fn.parameters.map(({ type }, i): Expression => {
        const argument = node.arguments[i];
        if (argument !== undefined) return readExpression(argument, own, type);
        if (type.kind !== "maybe" || !type.undefined) throw new Refusal(node, `\`${name}\` takes ${String(fn.parameters.length)} values`);
        return { kind: "nothing", value: "undefined", type };
      });
      if (values.flatMap(readsOf).some((read) => !fixed.has(read.name))) throw new Refusal(node, `\`${name}\` cannot be called with the item of an \`every\` or \`some\``);
      const result: Variable = { name: nameFor(name), source: name, type: caught ? BOOL : fn.result };
      fixed.add(result.name);
      steps.push({ kind: "call", fn, values, result, caught });
      return { kind: "variable", name: result.name, type: result.type };
    };

    const reading = readingWith(
      { ...base, rule: true, lookup: (name) => known.get(name), name: nameFor },
      (node, name, own) => {
        if (parsed.imports.get(name) === "throws") {
          const [given] = node.arguments;
          const inner = given !== undefined && ts.isArrowFunction(given) && !ts.isBlock(given.body) ? bare(given.body) : undefined;
          const fn = inner !== undefined && ts.isCallExpression(inner) && ts.isIdentifier(inner.expression) ? fnOf(inner.expression.text, node) : null;
          if (fn === null || inner === undefined || !ts.isCallExpression(inner)) throw new Refusal(node, "`throws` is written throws(() => fn(value)), with a function of the source file");
          return step(inner, fn.name, fn, own, true);
        }
        const fn = fnOf(name, node);
        return fn === null ? undefined : step(node, name, fn, own, false);
      },
      (node, name, values, own) => {
        const found = project.find(parsed, name, "value");
        return found === null || found.parsed === parsed ? undefined : source.reading(found.parsed).inline(node, found.name, values, own);
      },
    );

    const done = (value: Expression): Theorem => {
      if (!steps.some((s) => s.kind === "call")) throw new Refusal(call, "this theorem calls no function of the source file");
      return { title: title.text, at, parameters, steps, claim: value };
    };
    if (!ts.isBlock(claim.body)) return done(readTest(claim.body, reading));
    for (const [i, statement] of claim.body.statements.entries()) {
      const library = calleeOf(statement, parsed);
      if (library?.name === "given") {
        const [condition] = library.call.arguments;
        if (condition === undefined || library.call.arguments.length !== 1) throw new Refusal(statement, "`given` takes one condition");
        const value = readTest(condition, reading);
        steps.push({ kind: "given", condition: value });
      } else if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) throw new Refusal(declaration, "a theorem's constant must be a plain name with a value");
          known.set(declaration.name.text, readExpression(declaration.initializer, reading, declaration.type === undefined ? null : typeAt(declaration.type, declaration)));
        }
      } else if (ts.isReturnStatement(statement) && statement.expression !== undefined && i === claim.body.statements.length - 1) return done(readTest(statement.expression, reading));
      else throw new Refusal(statement, "a theorem can hold `const`, `given(...)` and one `return` at the end");
    }
    throw new Refusal(claim, "a theorem must return what it claims");
  };

  /** Reads `invariant(fn, 1, claim)` or `decreases(fn, 1, value)`. */
  const readLoopFact = (kind: string, call: ts.CallExpression): void => {
    const [subject, position, claim] = call.arguments;
    if (subject === undefined || !ts.isIdentifier(subject) || position === undefined || !ts.isNumericLiteral(position) || claim === undefined || !ts.isArrowFunction(claim) || ts.isBlock(claim.body) || call.arguments.length !== 3) throw new Refusal(call, kind === "invariant" ? "an invariant is written invariant(fn, 1, (value: Int) => ...)" : "what shrinks is written decreases(fn, 1, (value: Int) => ...)");
    if (!subjects.has(subject.text) && project.find(parsed, subject.text, "value")?.parsed === parsed) throw new Refusal(subject, `\`${subject.text}\` is not imported from the source file`);
    const fn = fnOf(subject.text, subject);
    if (fn === null) throw new Refusal(subject, `\`${subject.text}\` is not imported from the source file`);
    const loop = fn.loops[Number(position.text) - 1];
    if (loop === undefined) throw new Refusal(position, `\`${fn.name}\` has ${fn.loops.length === 0 ? "no loop" : `${String(fn.loops.length)} loop${fn.loops.length === 1 ? "" : "s"}`}`);
    const known = new Map<string, Expression>();
    for (const parameter of claim.parameters) {
      if (!ts.isIdentifier(parameter.name)) throw new Refusal(parameter, "an invariant's value must be a plain name");
      const name = parameter.name.text;
      if (name === loop.item) throw new Refusal(parameter, `\`${name}\` has a value only during a turn; an invariant is about the moments between turns`);
      const variable = loop.scope.get(name);
      if (variable === undefined) throw new Refusal(parameter, `\`${fn.name}\` has no variable \`${name}\` around this loop`);
      const type = typeAt(parameter.type, parameter);
      if (shapeOf(type) !== shapeOf(variable.type)) throw new Refusal(parameter, `\`${name}\` has another type in \`${fn.name}\``);
      known.set(name, { kind: "variable", name: variable.name, type: variable.type });
    }
    const nameFor = createNames();
    const base = source.reading(parsed);
    const reading = readingWith(
      { ...base, rule: true, inside: true, lookup: (name) => known.get(name), name: (name) => markName(nameFor(name), String(loop.number)) },
      () => undefined,
      (node, name, values, own) => {
        const found = project.find(parsed, name, "value");
        return found === null || found.parsed === parsed ? undefined : source.reading(found.parsed).inline(node, found.name, values, own);
      },
    );
    const at = parsed.place(claim.body);
    if (kind === "invariant") loop.invariants.push({ at, claim: readTest(claim.body, reading) });
    else if (loop.over.kind !== "while") throw new Refusal(call, "this loop counts its turns, so it needs nothing to shrink");
    else loop.over.measure = { at, value: readExpression(claim.body, reading, INT) };
  };

  for (const statement of parsed.tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined && ts.isArrowFunction(declaration.initializer)) helpers.set(declaration.name.text, declaration.initializer);
  }
  for (const statement of parsed.tree.statements) {
    const library = calleeOf(statement, parsed);
    const known = library !== null && SAYS.has(library.name);
    if (ts.isImportDeclaration(statement) || ts.isVariableStatement(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isEmptyStatement(statement)) continue;
    const title = library?.call.arguments[0];
    const name = title !== undefined && ts.isStringLiteralLike(title) ? title.text : (library?.name ?? "proof file");
    try {
      if (!known) throw new Refusal(statement, "a proof file holds only imports, helper functions, theorems and facts about loops");
      if (library.name === "theorem") theorems.push(readTheorem(library.call));
      else readLoopFact(library.name, library.call);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const tree = error.node.getSourceFile() as ts.SourceFile | undefined;
      refused.push({ name, at: parsed.place(tree === parsed.tree ? error.node : statement), reason: error.message });
    }
  }
  return theorems;
};
