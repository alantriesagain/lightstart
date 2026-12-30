/**
 * @file Reads the marked functions of a source file into the internal form.
 * TypeScript and JavaScript typed with JSDoc give the same form.
 */

import ts from "typescript";
import type { Expression, Fn, Growth, Loop, Place, Refused, Statement, Type, Variable } from "../form.ts";
import { Refusal, bare, expectType, itemOf, readExpression, typeOf } from "./expression.ts";
import type { Reading } from "./expression.ts";
import { createNames, isPlainName } from "./names.ts";

/** A parsed file and the places its report names. */
export interface Parsed {
  file: string;
  tree: ts.SourceFile;
  imports: Map<string, string>;
  place: (node: ts.Node) => number;
}

/** Parses `text`, or throws when it is not valid TypeScript or JavaScript. */
export const parseFile = (file: string, text: string, places: Place[]): Parsed => {
  const script = /\.[cm]?js$/.test(file);
  const tree = ts.createSourceFile(file, text, { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseAll }, true, script ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const errors = (tree as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  const place = (node: ts.Node): number => {
    const { line, character } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    return places.push({ file, line: line + 1, column: character + 1, text: node.getText(tree).replace(/\s+/g, " ") }) - 1;
  };
  const first = errors[0];
  if (first !== undefined) {
    const { line } = tree.getLineAndCharacterOfPosition(first.start ?? 0);
    throw new SyntaxError(`${file}:${String(line + 1)}: ${ts.flattenDiagnosticMessageText(first.messageText, " ")}`);
  }
  const imports = new Map<string, string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "@lightstart/prove") continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) imports.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return { file, tree, imports, place };
};

/** The internal type a type annotation names. */
export const readType = (node: ts.TypeNode | undefined, at: ts.Node): Type => {
  if (node === undefined) throw new Refusal(at, "this needs a type: Int, boolean, Int[] or boolean[]");
  if (ts.isParenthesizedTypeNode(node)) return readType(node.type, at);
  if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) return readType(node.type, at);
  if (node.kind === ts.SyntaxKind.BooleanKeyword) return "bool";
  if (node.kind === ts.SyntaxKind.NumberKeyword) throw new Refusal(node, "`number` can hold decimals; use `Int` from @lightstart/prove");
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    if (node.typeName.text === "Int") return "int";
    const item = node.typeArguments?.[0];
    if ((node.typeName.text === "Array" || node.typeName.text === "ReadonlyArray") && item !== undefined) return arrayOf(readType(item, at), node);
  }
  if (ts.isImportTypeNode(node) && node.qualifier !== undefined && ts.isIdentifier(node.qualifier) && node.qualifier.text === "Int") return "int";
  if (ts.isArrayTypeNode(node)) return arrayOf(readType(node.elementType, at), node);
  throw new Refusal(node, `the type \`${node.getText()}\` is not supported yet`);
};

const arrayOf = (item: Type, node: ts.Node): Type => {
  if (item === "int") return "ints";
  if (item === "bool") return "bools";
  throw new Refusal(node, "an array of arrays is not supported yet");
};

type FunctionNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** A top-level function and where its comment is. */
interface Declared {
  name: string;
  node: FunctionNode;
  host: ts.Node;
}

const declaredFunctions = (tree: ts.SourceFile): Declared[] =>
  tree.statements.flatMap((statement): Declared[] => {
    if (ts.isFunctionDeclaration(statement)) return statement.name === undefined || statement.body === undefined ? [] : [{ name: statement.name.text, node: statement, host: statement }];
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.flatMap((declaration) => {
      const value = declaration.initializer;
      return value !== undefined && ts.isIdentifier(declaration.name) && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) ? [{ name: declaration.name.text, node: value, host: declaration }] : [];
    });
  });

const MARKS = new Set(["proven", "requires"]);
const LATER = new Set(["throws", "exception", "decreases", "assumed"]);

const tagText = (tag: ts.JSDocTag): string => (typeof tag.comment === "string" ? tag.comment : (ts.getTextOfJSDocComment(tag.comment) ?? "")).trim();

/** Reads the text of a rule in a comment as an expression. */
const readRule = (text: string, tag: ts.JSDocTag, at: number, reading: Reading): Expression => {
  const tree = ts.createSourceFile("rule.ts", `(${text}\n);`, ts.ScriptTarget.Latest, true);
  const errors = (tree as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  const statement = tree.statements[0];
  if (errors.length > 0 || tree.statements.length !== 1 || statement === undefined || !ts.isExpressionStatement(statement)) throw new Refusal(tag, "this rule is not an expression");
  try {
    return expectType(readExpression(statement.expression, { ...reading, rule: true, place: () => at }), "bool", statement);
  } catch (error) {
    if (error instanceof Refusal) throw new Refusal(tag, error.message);
    throw error;
  }
};

interface Scope {
  names: Map<string, Variable>;
  parent: Scope | null;
}

const find = (scope: Scope | null, name: string): Variable | undefined => (scope === null ? undefined : (scope.names.get(name) ?? find(scope.parent, name)));

const visible = (scope: Scope | null): Map<string, Variable> => (scope === null ? new Map<string, Variable>() : new Map([...visible(scope.parent), ...scope.names]));

/** The arrays a function changes, by name; each must have one name only. */
const changedArrays = (body: ts.Node): Set<string> => {
  const changed = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text !== "length" && ts.isExpressionStatement(node.parent)) {
      const object = bare(node.expression.expression);
      if (ts.isIdentifier(object)) changed.add(object.text);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const target = bare(node.left);
      if (ts.isElementAccessExpression(target)) {
        const object = bare(target.expression);
        if (ts.isIdentifier(object)) changed.add(object.text);
      }
    }
    if ((ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) && ts.isElementAccessExpression(bare(node.operand))) {
      const object = bare((bare(node.operand) as ts.ElementAccessExpression).expression);
      if (ts.isIdentifier(object)) changed.add(object.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return changed;
};

/** Refuses a second name for an array the function changes: a change through one would show through the other. */
const refuseSharing = (body: ts.Node, changed: Set<string>): void => {
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && changed.has(node.text)) {
      let parent = node.parent;
      let child: ts.Node = node;
      while (ts.isParenthesizedExpression(parent)) {
        child = parent;
        parent = parent.parent;
      }
      const alone =
        (ts.isPropertyAccessExpression(parent) && (parent.expression === child || parent.name === child)) ||
        (ts.isElementAccessExpression(parent) && parent.expression === child) ||
        (ts.isVariableDeclaration(parent) && parent.name === child) ||
        ts.isReturnStatement(parent) ||
        (ts.isForOfStatement(parent) && parent.expression === child) ||
        ts.isSpreadElement(parent) ||
        (ts.isBinaryExpression(parent) && parent.left === child && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken);
      if (!alone) throw new Refusal(node, `\`${node.text}\` is an array this function changes, so it can have no second name; copy it with [...${node.text}]`);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
};

const alwaysReturns = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || (s.kind === "if" && alwaysReturns(s.yes) && alwaysReturns(s.no)));

const mayReturn = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || (s.kind === "if" && (mayReturn(s.yes) || mayReturn(s.no))) || (s.kind === "loop" && s.returns));

/** The variables `statements` change that were declared before them. */
export const changedBy = (statements: Statement[]): Variable[] => {
  const declared = new Set<string>();
  const changed = new Map<string, Variable>();
  const add = (variable: Variable): void => {
    if (!declared.has(variable.name)) changed.set(variable.name, variable);
  };
  const visit = (list: Statement[]): void => {
    for (const s of list) {
      if (s.kind === "assign" && s.declares) declared.add(s.variable.name);
      else if (s.kind === "assign" || s.kind === "push" || s.kind === "put") add(s.variable);
      else if (s.kind === "if") {
        visit(s.yes);
        visit(s.no);
      } else if (s.kind === "loop") s.state.forEach(add);
    }
  };
  visit(statements);
  return [...changed.values()];
};

/** The least and the most a number written out, or chosen between numbers written out, can be. */
const rangeOf = (e: Expression): { least: number; most: number } | null => {
  if (e.kind === "int") return { least: e.value, most: e.value };
  if (e.kind !== "choose") return null;
  const yes = rangeOf(e.yes);
  const no = rangeOf(e.no);
  return yes === null || no === null ? null : { least: Math.min(yes.least, no.least), most: Math.max(yes.most, no.most) };
};

/** How far one turn can move `name`, or null when the body changes it in a way with no fixed step. */
const stepOf = (statements: Statement[], name: string): { least: number; most: number } | null => {
  let least = 0;
  let most = 0;
  for (const s of statements) {
    if (s.kind === "push" && s.variable.name === name) {
      least += 1;
      most += 1;
    } else if (s.kind === "assign" && s.variable.name === name) {
      const value = s.value;
      if (value.kind !== "operation" || (value.operator !== "add" && value.operator !== "sub") || value.left.kind !== "variable" || value.left.name !== name) return null;
      const by = rangeOf(value.right);
      if (by === null) return null;
      least += value.operator === "add" ? by.least : -by.most;
      most += value.operator === "add" ? by.most : -by.least;
    } else if (s.kind === "if") {
      const yes = stepOf(s.yes, name);
      const no = stepOf(s.no, name);
      if (yes === null || no === null) return null;
      least += Math.min(yes.least, no.least);
      most += Math.max(yes.most, no.most);
    } else if (s.kind === "loop" && s.state.some((v) => v.name === name)) {
      const inner = stepOf(s.body, name);
      if (inner === null || inner.least !== 0 || inner.most !== 0) return null;
    }
  }
  return { least, most };
};

const growthOf = (state: Variable[], body: Statement[]): Growth[] =>
  state.flatMap((variable) => {
    const step = variable.type === "bool" ? null : stepOf(body, variable.name);
    return step === null ? [] : [{ variable, ...step }];
  });

/** The variables an expression reads, and whether it reads only the length of each. */
export const readsOf = (e: Expression): Array<{ name: string; length: boolean }> => {
  if (e.kind === "variable") return [{ name: e.name, length: false }];
  if (e.kind === "length" && e.array.kind === "variable") return [{ name: e.array.name, length: true }];
  return Object.values(e).flatMap((part: unknown) => (typeof part === "object" && part !== null && "kind" in part ? readsOf(part as Expression) : []));
};

const changesLength = (statements: Statement[], name: string): boolean =>
  statements.some((s) => ((s.kind === "push" || s.kind === "assign") && s.variable.name === name) || (s.kind === "if" && (changesLength(s.yes, name) || changesLength(s.no, name))) || (s.kind === "loop" && changesLength(s.body, name)));

const COMPOUND = new Map<ts.SyntaxKind, "add" | "sub" | "mul" | "rem">([
  [ts.SyntaxKind.PlusEqualsToken, "add"],
  [ts.SyntaxKind.MinusEqualsToken, "sub"],
  [ts.SyntaxKind.AsteriskEqualsToken, "mul"],
  [ts.SyntaxKind.PercentEqualsToken, "rem"],
]);

/** Reads one function, or throws a `Refusal`. */
const readFunction = ({ name, node, host }: Declared, parsed: Parsed): Fn => {
  const { place } = parsed;
  const at = place(node.name ?? (ts.isVariableDeclaration(host) ? host.name : host));
  if (!isPlainName(name)) throw new Refusal(host, "this name has letters Lean cannot hold");
  if (node.asteriskToken !== undefined) throw new Refusal(host, "a generator is not supported");
  if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true) throw new Refusal(host, "an `async` function is not supported");
  const nameFor = createNames();
  const loops: Loop[] = [];
  const parameters: Variable[] = [];
  const top: Scope = { names: new Map(), parent: null };

  const declare = (scope: Scope, id: ts.BindingName, type: Type): Variable => {
    if (!ts.isIdentifier(id)) throw new Refusal(id, "destructuring is not supported yet");
    if (!isPlainName(id.text)) throw new Refusal(id, "this name has letters Lean cannot hold");
    const variable: Variable = { name: nameFor(id.text), source: id.text, type };
    scope.names.set(id.text, variable);
    return variable;
  };

  for (const parameter of node.parameters) {
    if (parameter.dotDotDotToken !== undefined || parameter.questionToken !== undefined || parameter.initializer !== undefined) throw new Refusal(parameter, "an optional, default or rest parameter is not supported yet");
    parameters.push(declare(top, parameter.name, readType(parameter.type ?? ts.getJSDocType(parameter), parameter)));
  }

  const changed = node.body === undefined ? new Set<string>() : changedArrays(node.body);
  if (node.body !== undefined) refuseSharing(node.body, changed);

  const readingOf = (scope: Scope): Reading => ({
    rule: false,
    place,
    name: nameFor,
    imports: parsed.imports,
    lookup: (source) => {
      const variable = find(scope, source);
      return variable === undefined ? undefined : { kind: "variable", name: variable.name, type: variable.type };
    },
  });

  const isFresh = (value: ts.Expression): boolean => ts.isArrayLiteralExpression(bare(value));

  const readValue = (value: ts.Expression, scope: Scope, type: Type | null): Expression => {
    const inner = bare(value);
    if (ts.isConditionalExpression(inner) && [inner.whenTrue, inner.whenFalse].some(isFresh)) {
      const test = expectType(readExpression(inner.condition, readingOf(scope)), "bool", inner.condition);
      const yes = readValue(inner.whenTrue, scope, type);
      return { kind: "choose", test, yes, no: expectType(readValue(inner.whenFalse, scope, typeOf(yes)), typeOf(yes), inner.whenFalse), type: typeOf(yes) };
    }
    if (!ts.isArrayLiteralExpression(inner)) return readExpression(inner, readingOf(scope));
    const [only] = inner.elements;
    if (only !== undefined && inner.elements.length === 1 && ts.isSpreadElement(only)) {
      const copy = readExpression(only.expression, readingOf(scope));
      if (typeOf(copy) !== "ints" && typeOf(copy) !== "bools") throw new Refusal(only, "only an array can be copied this way");
      return copy;
    }
    const items = inner.elements.map((item) => {
      if (ts.isSpreadElement(item)) throw new Refusal(item, "`...` is supported only to copy a whole array, as in [...list]");
      return readExpression(item, readingOf(scope));
    });
    const first = items[0];
    const own = first === undefined ? type : arrayOf(typeOf(first), inner);
    if (own === null) throw new Refusal(inner, "this empty array needs a type, such as Int[]");
    if (own !== "ints" && own !== "bools") throw new Refusal(inner, "an array cannot be used here");
    items.forEach((item, i) => expectType(item, itemOf(own), inner.elements[i] ?? inner));
    return { kind: "list", items, type: own };
  };

  const readAssignment = (target: ts.Expression, scope: Scope, write: (current: () => Expression, type: Type) => Expression, value: ts.Expression | null): Statement => {
    const left = bare(target);
    if (ts.isIdentifier(left)) {
      const variable = find(scope, left.text);
      if (variable === undefined) throw new Refusal(left, `\`${left.text}\` is not a variable of this function`);
      if (changed.has(left.text) && value !== null && !isFresh(value)) throw new Refusal(value, `\`${left.text}\` is an array this function changes, so it must start as a new one: [] or [...list]`);
      return { kind: "assign", variable, declares: false, value: expectType(write(() => ({ kind: "variable", name: variable.name, type: variable.type }), variable.type), variable.type, value ?? target) };
    }
    if (ts.isElementAccessExpression(left)) {
      const object = bare(left.expression);
      const variable = ts.isIdentifier(object) ? find(scope, object.text) : undefined;
      if (variable === undefined) throw new Refusal(left, "only an array this function created can be changed");
      if (parameters.includes(variable)) throw new Refusal(left, `\`${variable.source}\` belongs to the caller; copy it with [...${variable.source}] before changing it`);
      if (variable.type !== "ints" && variable.type !== "bools") throw new Refusal(left, "only an array has items to change");
      const item = itemOf(variable.type);
      const index = expectType(readExpression(left.argumentExpression, readingOf(scope)), "int", left.argumentExpression);
      const position = place(left);
      const array: Expression = { kind: "variable", name: variable.name, type: variable.type };
      return { kind: "put", variable, at: position, index, value: expectType(write(() => ({ kind: "item", at: position, array, index, type: item }), item), item, value ?? target) };
    }
    throw new Refusal(target, "only a variable or an array item can be assigned");
  };

  const readStep = (expression: ts.Expression, scope: Scope): Statement => {
    const inner = bare(expression);
    if (ts.isPostfixUnaryExpression(inner) || (ts.isPrefixUnaryExpression(inner) && (inner.operator === ts.SyntaxKind.PlusPlusToken || inner.operator === ts.SyntaxKind.MinusMinusToken))) {
      const operator = inner.operator === ts.SyntaxKind.PlusPlusToken ? "add" : "sub";
      return readAssignment(inner.operand, scope, (current) => ({ kind: "operation", operator, at: place(inner), left: expectType(current(), "int", inner.operand), right: { kind: "int", value: 1 } }), null);
    }
    if (ts.isBinaryExpression(inner)) {
      if (inner.operatorToken.kind === ts.SyntaxKind.EqualsToken) return readAssignment(inner.left, scope, (_, type) => readValue(inner.right, scope, type), inner.right);
      const operator = COMPOUND.get(inner.operatorToken.kind);
      if (operator !== undefined)
        return readAssignment(inner.left, scope, (current) => ({ kind: "operation", operator, at: place(inner), left: expectType(current(), "int", inner.left), right: expectType(readExpression(inner.right, readingOf(scope)), "int", inner.right) }), inner.right);
    }
    if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression)) {
      const object = bare(inner.expression.expression);
      const variable = ts.isIdentifier(object) ? find(scope, object.text) : undefined;
      if (variable !== undefined && (variable.type === "ints" || variable.type === "bools")) {
        if (inner.expression.name.text !== "push") throw new Refusal(inner, `\`.${inner.expression.name.text}()\` is not supported yet; an array can change with push and with list[i] = value`);
        if (parameters.includes(variable)) throw new Refusal(inner, `\`${variable.source}\` belongs to the caller; copy it with [...${variable.source}] before changing it`);
        const [value] = inner.arguments;
        if (value === undefined || inner.arguments.length !== 1 || ts.isSpreadElement(value)) throw new Refusal(inner, "`push` takes one value here");
        return { kind: "push", variable, value: expectType(readExpression(value, readingOf(scope)), itemOf(variable.type), value) };
      }
    }
    throw new Refusal(expression, "this statement is not supported");
  };

  const readLoop = (statement: ts.ForStatement | ts.ForOfStatement, outer: Scope): Loop => {
    const number = loops.length + 1;
    const position = place(statement);
    const scope: Scope = { names: new Map(), parent: outer };
    const declarations = statement.initializer;
    const [declaration] = declarations !== undefined && ts.isVariableDeclarationList(declarations) ? declarations.declarations : [];
    if (declaration === undefined || (declarations as ts.VariableDeclarationList).declarations.length !== 1) throw new Refusal(statement, "a loop must declare its own single variable");
    if (((declarations as ts.VariableDeclarationList).flags & ts.NodeFlags.BlockScoped) === 0) throw new Refusal(statement, "`var` is not supported; use `let` or `const`");
    const loop: Loop = { kind: "loop", at: position, number, variable: { name: "", source: "", type: "int" }, over: { kind: "up", from: { kind: "int", value: 0 }, to: { kind: "int", value: 0 } }, state: [], growth: [], scope: new Map(), returns: false, invariants: [], body: [] };
    loops.push(loop);
    if (ts.isForOfStatement(statement)) {
      if (statement.awaitModifier !== undefined) throw new Refusal(statement, "`for await` is not supported");
      const array = readExpression(statement.expression, readingOf(outer));
      if (typeOf(array) !== "ints" && typeOf(array) !== "bools") throw new Refusal(statement.expression, "this must be an array");
      loop.over = { kind: "items", array };
      loop.variable = declare(scope, declaration.name, itemOf(typeOf(array)));
    } else {
      const test = statement.condition === undefined ? undefined : bare(statement.condition);
      const step = statement.incrementor === undefined ? undefined : bare(statement.incrementor);
      const shape = "only a counting loop is supported yet, such as for (let i = 0; i < n; i++)";
      if (declaration.initializer === undefined || test === undefined || step === undefined || !ts.isBinaryExpression(test) || !ts.isIdentifier(declaration.name)) throw new Refusal(statement, shape);
      const from = expectType(readExpression(declaration.initializer, readingOf(outer)), "int", declaration.initializer);
      const source = declaration.name.text;
      const left = bare(test.left);
      loop.variable = declare(scope, declaration.name, "int");
      const counter = loop.variable;
      const reading = readingOf(scope);
      const to = expectType(readExpression(test.right, reading), "int", test.right);
      const token = test.operatorToken.kind;
      const change = readStep(step, scope);
      const by = change.kind === "assign" && change.variable === counter && change.value.kind === "operation" && change.value.left.kind === "variable" && change.value.left.name === counter.name && change.value.right.kind === "int" && change.value.right.value === 1 ? change.value.operator : null;
      if (!ts.isIdentifier(left) || left.text !== source || readsOf(to).some((r) => r.name === counter.name)) throw new Refusal(statement, shape);
      const one: Expression = { kind: "int", value: 1 };
      if (by === "add" && token === ts.SyntaxKind.LessThanToken) loop.over = { kind: "up", from, to };
      else if (by === "add" && token === ts.SyntaxKind.LessThanEqualsToken) loop.over = { kind: "up", from, to: { kind: "operation", operator: "add", at: place(step), left: to, right: one } };
      else if (by === "sub" && token === ts.SyntaxKind.GreaterThanToken) loop.over = { kind: "down", from, to };
      else if (by === "sub" && token === ts.SyntaxKind.GreaterThanEqualsToken) loop.over = { kind: "down", from, to: { kind: "operation", operator: "sub", at: place(step), left: to, right: one } };
      else throw new Refusal(statement, shape);
    }
    loop.body = readBlock(statement.statement, { names: new Map(), parent: scope });
    loop.scope = visible(scope);
    loop.returns = mayReturn(loop.body);
    loop.state = changedBy(loop.body);
    if (loop.state.includes(loop.variable)) throw new Refusal(statement, `the loop changes \`${loop.variable.source}\` in its body, so its turns cannot be counted`);
    if (loop.over.kind === "items") {
      const { array } = loop.over;
      if (readsOf(array).some((read) => loop.state.some((v) => v.name === read.name))) throw new Refusal(statement, "the loop changes the array it goes through");
    } else {
      const { to } = loop.over;
      for (const read of readsOf(to)) {
        if (loop.state.some((v) => v.name === read.name) && !(read.length && !changesLength(loop.body, read.name))) throw new Refusal(statement, "the loop's limit changes while it runs, so its turns cannot be counted");
      }
    }
    loop.growth = growthOf(loop.state, loop.body);
    return loop;
  };

  const readBlock = (statement: ts.Statement, scope: Scope): Statement[] => (ts.isBlock(statement) ? statement.statements.flatMap((s) => readStatement(s, scope)) : readStatement(statement, scope));

  const readStatement = (statement: ts.Statement, scope: Scope): Statement[] => {
    if (ts.isEmptyStatement(statement)) return [];
    if (ts.isBlock(statement)) return readBlock(statement, { names: new Map(), parent: scope });
    if (ts.isVariableStatement(statement)) {
      if ((statement.declarationList.flags & ts.NodeFlags.BlockScoped) === 0) throw new Refusal(statement, "`var` is not supported; use `let` or `const`");
      return statement.declarationList.declarations.map((declaration) => {
        if (declaration.initializer === undefined) throw new Refusal(declaration, "a variable must start with a value");
        const annotation = declaration.type ?? ts.getJSDocType(declaration);
        const type = annotation === undefined ? null : readType(annotation, declaration);
        const value = readValue(declaration.initializer, scope, type);
        if (type !== null) expectType(value, type, declaration.initializer);
        if (ts.isIdentifier(declaration.name) && changed.has(declaration.name.text) && !isFresh(declaration.initializer)) throw new Refusal(declaration.initializer, `\`${declaration.name.text}\` is an array this function changes, so it must start as a new one: [] or [...list]`);
        return { kind: "assign", variable: declare(scope, declaration.name, typeOf(value)), value, declares: true };
      });
    }
    if (ts.isExpressionStatement(statement)) return [readStep(statement.expression, scope)];
    if (ts.isReturnStatement(statement)) {
      if (statement.expression === undefined) throw new Refusal(statement, "a proven function must return a value");
      return [{ kind: "return", value: readValue(statement.expression, scope, declaredResult) }];
    }
    if (ts.isIfStatement(statement)) {
      const test = expectType(readExpression(statement.expression, readingOf(scope)), "bool", statement.expression);
      const yes = readBlock(statement.thenStatement, { names: new Map(), parent: scope });
      const no = statement.elseStatement === undefined ? [] : readBlock(statement.elseStatement, { names: new Map(), parent: scope });
      return [{ kind: "if", test, yes, no }];
    }
    if (ts.isForStatement(statement) || ts.isForOfStatement(statement)) return [readLoop(statement, scope)];
    if (ts.isWhileStatement(statement) || ts.isDoStatement(statement)) throw new Refusal(statement, "`while` is not supported yet; use a counting `for` loop");
    if (ts.isThrowStatement(statement)) throw new Refusal(statement, "`throw` is not supported yet");
    if (ts.isBreakStatement(statement) || ts.isContinueStatement(statement)) throw new Refusal(statement, "`break` and `continue` are not supported yet");
    throw new Refusal(statement, "this statement is not supported");
  };

  const resultNode = node.type ?? (/\.[cm]?js$/.test(parsed.file) ? ts.getJSDocReturnType(host) : undefined);
  const declaredResult = resultNode === undefined ? null : readType(resultNode, node);

  const requires: Expression[] = [];
  for (const tag of ts.getJSDocTags(host)) {
    if (LATER.has(tag.tagName.text)) throw new Refusal(tag, `\`@${tag.tagName.text}\` is not supported yet`);
    if (tag.tagName.text === "requires") requires.push(readRule(tagText(tag), tag, place(tag), readingOf(top)));
  }

  if (node.body === undefined) throw new Refusal(host, "this function has no body");
  const body: Statement[] = ts.isBlock(node.body) ? readBlock(node.body, { names: new Map(), parent: top }) : [{ kind: "return", value: readValue(node.body, top, declaredResult) }];
  if (!alwaysReturns(body)) throw new Refusal(host, "this function can end without returning a value");
  const results: Type[] = [];
  const collect = (list: Statement[]): void => {
    for (const s of list) {
      if (s.kind === "return") results.push(typeOf(s.value));
      else if (s.kind === "if") {
        collect(s.yes);
        collect(s.no);
      } else if (s.kind === "loop") collect(s.body);
    }
  };
  collect(body);
  const result = declaredResult ?? results[0] ?? "int";
  if (results.some((type) => type !== result)) throw new Refusal(host, "every return must give the declared type");
  return { name, at, parameters, result, requires, body, loops };
};

/** Refuses a file that gives `Math` or `Int` a meaning of its own, which every function in it would then use. */
const refuseOwnMeaning = (tree: ts.SourceFile): void => {
  for (const statement of tree.statements) {
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === "Int" && statement.type.kind !== ts.SyntaxKind.NumberKeyword) throw new Refusal(statement, "this file gives `Int` another meaning");
    const names = ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((d) => d.name) : ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement) ? [statement.name] : [];
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
    const imported = bindings === undefined ? [] : [bindings.name, ...(bindings.namedBindings === undefined ? [] : ts.isNamedImports(bindings.namedBindings) ? bindings.namedBindings.elements.map((e) => e.name) : [bindings.namedBindings.name])];
    if ([...names, ...imported].some((name) => name !== undefined && name.getText(tree) === "Math")) throw new Refusal(statement, "this file gives `Math` another meaning");
  }
};

/** Reads the functions of `parsed` that carry a tag or are in `wanted`; one that cannot be read lands in `refused`. */
export const readFunctions = (parsed: Parsed, wanted: Set<string>, refused: Refused[]): Fn[] =>
  declaredFunctions(parsed.tree).flatMap((declared) => {
    const marked = ts.getJSDocTags(declared.host).some((tag) => MARKS.has(tag.tagName.text));
    if (!marked && !wanted.has(declared.name)) return [];
    try {
      refuseOwnMeaning(parsed.tree);
      return [readFunction(declared, parsed)];
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      refused.push({ name: declared.name, at: parsed.place(error.node), reason: error.message });
      return [];
    }
  });

/** The names of marked things that are not top-level functions, which would otherwise be passed over in silence. */
export const readStrayMarks = (parsed: Parsed, refused: Refused[]): void => {
  const hosts = new Set<ts.Node>(declaredFunctions(parsed.tree).map((d) => d.host));
  const visit = (node: ts.Node): void => {
    if (!hosts.has(node) && !ts.isVariableStatement(node) && !ts.isVariableDeclarationList(node) && !ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) {
      const own = ts.getJSDocTags(node).find((tag) => tag.tagName.text === "proven" && tag.parent.parent === node);
      if (own !== undefined) refused.push({ name: node.getText(parsed.tree).split(/[({\n]/)[0]?.trim() ?? "", at: parsed.place(node), reason: "only a top-level function can be proven" });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed.tree);
};
