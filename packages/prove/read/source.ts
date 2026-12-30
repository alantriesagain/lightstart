/**
 * @file Reads the marked functions of a source file, and the functions they
 * call, into the internal form. TypeScript and JavaScript typed with JSDoc
 * give the same form.
 */

import ts from "typescript";
import { BOOL, INT, NEVER, TEXT } from "../form.ts";
import type { BitOperator, Constant, Expression, Fn, Hidden, Loop, Operator, Refused, Statement, Type, Value, Variable } from "../form.ts";
import { createEvaluator } from "../try/evaluate.ts";
import { BITS, bare, coerce, fieldOf, plus, readExpression, readSteps, readTest, unpack, unwrap } from "./expression.ts";
import type { Reading } from "./expression.ts";
import { changedBy, changedNames, growthOf, mayExit, mayThrowAway, measureOf, measureOfExit, passedBy, readsOf } from "./flow.ts";
import { createNames, isPlainName } from "./names.ts";
import { Refusal } from "./project.ts";
import type { Found, Parsed, Project } from "./project.ts";
import { readType } from "./type.ts";
import { isList, join, maybe, typeOf, widen } from "./types.ts";

type FunctionNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** A top-level function and where its comment is. */
interface Declared {
  name: string;
  node: FunctionNode;
  host: ts.Node;
}

/** The function a declaration holds, if it is one. */
const functionOf = (node: ts.Node): Declared | null => {
  if (ts.isFunctionDeclaration(node)) return node.name === undefined || node.body === undefined ? null : { name: node.name.text, node, host: node };
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || node.initializer === undefined) return null;
  const value = bare(node.initializer);
  return ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? { name: node.name.text, node: value, host: node } : null;
};

const declaredFunctions = (tree: ts.SourceFile): Declared[] =>
  tree.statements.flatMap((statement) => (ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [statement]).map(functionOf).filter((declared) => declared !== null));

const MARKS = new Set(["proven", "requires"]);
const LATER = new Set(["exception", "decreases", "assumed"]);

const tagText = (tag: ts.JSDocTag): string => (typeof tag.comment === "string" ? tag.comment : (ts.getTextOfJSDocComment(tag.comment) ?? "")).trim();

/** Reads the text of a rule in a comment as a test. */
const readRule = (text: string, tag: ts.JSDocTag, at: number, reading: Reading): Expression => {
  const tree = ts.createSourceFile("rule.ts", `(${text}\n);`, ts.ScriptTarget.Latest, true);
  const errors = (tree as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  const statement = tree.statements[0];
  if (errors.length > 0 || tree.statements.length !== 1 || statement === undefined || !ts.isExpressionStatement(statement)) throw new Refusal(tag, "this rule is not an expression");
  try {
    return coerce(readExpression(statement.expression, { ...reading, rule: true, inside: true, place: () => at }), BOOL, statement, { place: () => at });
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
const within = (parent: Scope): Scope => ({ names: new Map(), parent });
const visible = (scope: Scope | null): Map<string, Variable> => (scope === null ? new Map<string, Variable>() : new Map([...visible(scope.parent), ...scope.names]));

/** Refuses a second name for an array or object the function changes: a change through one would show through the other. */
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
        (ts.isPropertyAssignment(parent) && parent.name === child) ||
        ts.isReturnStatement(parent) ||
        (ts.isForOfStatement(parent) && parent.expression === child) ||
        ts.isSpreadElement(parent) ||
        ts.isSpreadAssignment(parent) ||
        ts.isParameter(parent) ||
        (ts.isBinaryExpression(parent) && parent.left === child && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken);
      if (!alone) throw new Refusal(node, `\`${node.text}\` is an array or object this function changes, so it can have no second name; copy it with [...${node.text}]`);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
};

const COPIES = new Set(["map", "filter", "slice", "concat"]);

/** Whether `value` makes a new array or object, which nothing else can name. */
const isFresh = (value: ts.Expression): boolean => {
  const inner = bare(value);
  if (ts.isConditionalExpression(inner)) return isFresh(inner.whenTrue) && isFresh(inner.whenFalse);
  if (ts.isAsExpression(inner)) return isFresh(inner.expression);
  return ts.isArrayLiteralExpression(inner) || ts.isObjectLiteralExpression(inner) || (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression) && COPIES.has(inner.expression.name.text));
};

const COMPOUND = new Map<ts.SyntaxKind, Operator | BitOperator>([
  [ts.SyntaxKind.PlusEqualsToken, "add"],
  [ts.SyntaxKind.MinusEqualsToken, "sub"],
  [ts.SyntaxKind.AsteriskEqualsToken, "mul"],
  [ts.SyntaxKind.PercentEqualsToken, "rem"],
  [ts.SyntaxKind.AmpersandEqualsToken, "bitand"],
  [ts.SyntaxKind.BarEqualsToken, "bitor"],
  [ts.SyntaxKind.CaretEqualsToken, "bitxor"],
  [ts.SyntaxKind.LessThanLessThanEqualsToken, "shl"],
  [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken, "shr"],
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, "ushr"],
]);

const isBits = (operator: Operator | BitOperator): operator is BitOperator => [...BITS.values(), "imul"].includes(operator);

const ONE: Expression = { kind: "int", value: 1 };
const NOTHING: Expression = { kind: "nothing", value: "undefined", type: maybe(NEVER, { undefined: true }) };

/** What is read of a set of files: each function once, in the order they need each other. */
export interface Source {
  functions: Fn[];
  /** The function `found` holds, read now if it was not before. */
  read: (found: Found, node: ts.Node) => Fn | null;
  /** What an expression of `parsed` is read against, before any variable. */
  reading: (parsed: Parsed) => Reading;
}

/** Whether `parsed` changes what its constant `name` holds. */
const isChanged = (parsed: Parsed, name: string): boolean => changedNames(parsed.tree, true).has(name);

/** A reader of functions and constants over `project`. */
export const createSource = (project: Project): Source => {
  const functions: Fn[] = [];
  const known = new Map<ts.Node, Fn | Refusal>();
  const open = new Set<ts.Node>();
  const constants = new Map<ts.Node, Expression>();
  const hidden: Hidden[] = [];
  const ids = new Map<string, number>();

  const idOf = (name: string): string => {
    const count = (ids.get(name) ?? 0) + 1;
    ids.set(name, count);
    return count === 1 ? name : `${name}'${String(count)}`;
  };

  const constantOf = (parsed: Parsed, name: string, node: ts.Node): Expression | undefined => {
    const found = project.find(parsed, name, "value");
    if (found === null || !ts.isVariableDeclaration(found.node) || functionOf(found.node) !== null) return undefined;
    const { node: declaration, parsed: owner } = found;
    const ready = constants.get(declaration);
    if (ready !== undefined) return ready;
    const fail = (reason: string): never => {
      throw new Refusal(node, reason);
    };
    if (declaration.initializer === undefined || (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) === 0) return fail(`\`${name}\` can change outside this function`);
    if (open.has(declaration)) return fail(`\`${name}\` needs itself`);
    open.add(declaration);
    try {
      let value = bare(declaration.initializer);
      let distinct = false;
      if (ts.isCallExpression(value) && value.expression.getText() === "Object.freeze" && value.arguments[0] !== undefined) value = bare(value.arguments[0]);
      if (ts.isNewExpression(value) && value.expression.getText() === "Set" && value.arguments?.[0] !== undefined) {
        value = bare(value.arguments[0]);
        distinct = true;
      }
      const own = reading(owner);
      const annotation = distinct ? undefined : (declaration.type ?? ts.getJSDocType(declaration));
      const read = readExpression(value, own, annotation === undefined ? null : readType(annotation, declaration, { project, parsed: owner, whole: true }));
      if (isChanged(owner, name)) return fail(`\`${name}\` is changed elsewhere in its file, so its value is not known`);
      const type = typeOf(read);
      const result = createEvaluator().value(read);
      const fixed: Value = distinct && Array.isArray(result) ? [...new Set(result)] : result;
      const expression: Expression =
        type.kind === "int" && typeof fixed === "bigint" ? { kind: "int", value: Number(fixed) } : type.kind === "bool" && typeof fixed === "boolean" ? { kind: "bool", value: fixed } : type.kind === "text" && typeof fixed === "string" ? { kind: "text", value: fixed } : { kind: "constant", constant: { id: idOf(name), type, value: fixed } satisfies Constant, type };
      constants.set(declaration, expression);
      return expression;
    } catch (error) {
      if (error instanceof Refusal && error.node === node) throw error;
      return fail(`the constant \`${name}\` cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      open.delete(declaration);
    }
  };

  const read = (found: Found, node: ts.Node): Fn | null => {
    const declared = functionOf(found.node);
    if (declared === null) return null;
    const ready = known.get(found.node);
    if (ready instanceof Refusal) throw new Refusal(node, `\`${declared.name}\` cannot be read: ${ready.message}`);
    if (ready !== undefined) return ready;
    if (open.has(found.node)) throw new Refusal(node, `\`${declared.name}\` calls itself, which is not supported yet`);
    open.add(found.node);
    try {
      const fn = readFunction(declared, found.parsed);
      known.set(found.node, fn);
      functions.push(fn);
      return fn;
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      known.set(found.node, error);
      throw node === found.node ? error : new Refusal(node, `\`${declared.name}\` cannot be read: ${error.message}`);
    } finally {
      open.delete(found.node);
    }
  };

  const argumentsFor = (fn: { name: string; parameters: Array<{ type: Type }> }, node: ts.CallExpression, own: Reading): Expression[] => {
    if (node.arguments.some(ts.isSpreadElement)) throw new Refusal(node, "`...` in a call is not supported yet");
    if (node.arguments.length > fn.parameters.length) throw new Refusal(node, `\`${fn.name}\` takes ${String(fn.parameters.length)} values`);
    return fn.parameters.map(({ type }, i) => {
      const argument = node.arguments[i];
      if (argument !== undefined) return readExpression(argument, own, type);
      if (type.kind !== "maybe" || !type.undefined) throw new Refusal(node, `\`${fn.name}\` takes ${String(fn.parameters.length)} values`);
      return { ...NOTHING, type } as Expression;
    });
  };

  const writing = new Set<ts.Node>();

  /** What an expression of `parsed` is read against, before any variable. */
  const reading = (parsed: Parsed): Reading => {
    const nameFor = createNames();
    return {
      rule: false,
      project,
      parsed,
      place: parsed.place,
      name: nameFor,
      inside: false,
      known: new Map(),
      lookup: () => undefined,
      constant: (name, node) => constantOf(parsed, name, node),
      hide: (source, run) => {
        const ready = hidden.find((own) => own.source === source);
        if (ready !== undefined) return ready;
        const made: Hidden = { id: hidden.length + 1, source, run };
        hidden.push(made);
        return made;
      },
      call: (node, name, own) => {
        const found = project.find(parsed, name, "value");
        const fn = found === null ? null : read(found, node);
        return fn === null ? undefined : { kind: "call", at: own.place(node), fn, values: argumentsFor(fn, node, own) };
      },
      inline: (node, name, values, own) => {
        const found = project.find(parsed, name, "value");
        const declared = found === null ? null : functionOf(found.node);
        if (found === null || declared === null) return undefined;
        const { node: fn, host } = declared;
        if (writing.has(fn)) throw new Refusal(node, `\`${name}\` calls itself, which is not supported yet`);
        if (ts.getJSDocTags(host).some((tag) => tag.tagName.text === "requires")) throw new Refusal(node, `\`${name}\` allows only some inputs, so it cannot be used inside a callback or a rule yet`);
        writing.add(fn);
        try {
          const parameters = new Map<string, Expression>();
          for (const [i, parameter] of fn.parameters.entries()) {
            if (!ts.isIdentifier(parameter.name) || parameter.initializer !== undefined || parameter.dotDotDotToken !== undefined) throw new Refusal(node, `\`${name}\` cannot be written out here`);
            const type = parameterType(parameter, found.parsed, false);
            parameters.set(parameter.name.text, coerce(values[i] ?? NOTHING, type, node, own));
          }
          const inner: Reading = { ...reading(found.parsed), rule: own.rule, inside: true, name: own.name, place: own.place, lookup: (source) => parameters.get(source) };
          const annotation = fn.type ?? (/\.[cm]?js$/.test(found.parsed.file) ? ts.getJSDocReturnType(host) : undefined);
          const result = annotation === undefined || ts.isTypePredicateNode(annotation) ? null : readType(annotation, fn, { project, parsed: found.parsed, whole: true });
          return ts.isBlock(fn.body ?? fn) ? readSteps((fn.body as ts.Block).statements, inner, result, fn) : readExpression(fn.body as ts.Expression, inner, result);
        } catch (error) {
          if (error instanceof Refusal && error.node !== node) throw new Refusal(node, `\`${name}\` cannot be written out here: ${error.message}`);
          throw error;
        } finally {
          writing.delete(fn);
        }
      },
    };
  };

  const parameterType = (parameter: ts.ParameterDeclaration, parsed: Parsed, whole: boolean): Type => {
    const annotation = parameter.type ?? ts.getJSDocType(parameter);
    const type = annotation === undefined && parameter.initializer !== undefined ? widen(typeOf(readExpression(parameter.initializer, reading(parsed)))) : readType(annotation, parameter, { project, parsed, whole });
    const tag = ts.getJSDocParameterTags(parameter)[0];
    return parameter.questionToken !== undefined || parameter.initializer !== undefined || (parameter.type === undefined && tag?.isBracketed === true) ? maybe(type, { undefined: true }) : type;
  };

  /** Reads one function, or throws a `Refusal`. */
  const readFunction = ({ name, node, host }: Declared, parsed: Parsed): Fn => {
    const { place } = parsed;
    const at = place(node.name ?? (ts.isVariableDeclaration(host) ? host.name : host));
    if (!isPlainName(name)) throw new Refusal(host, "this name has letters Lean cannot hold");
    if (node.asteriskToken !== undefined) throw new Refusal(host, "a generator is not supported");
    if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true) throw new Refusal(host, "an `async` function is not supported");
    if ((node.typeParameters?.length ?? 0) > 0) throw new Refusal(host, "a function with type parameters is not supported yet");
    const base = reading(parsed);
    const nameFor = base.name;
    const loops: Loop[] = [];
    const parameters: Variable[] = [];
    const top: Scope = { names: new Map(), parent: null };
    const tags = ts.getJSDocTags(host);

    const declare = (scope: Scope, id: ts.Identifier, type: Type): Variable => {
      if (!isPlainName(id.text)) throw new Refusal(id, "this name has letters Lean cannot hold");
      const variable: Variable = { name: nameFor(id.text), source: id.text, type };
      scope.names.set(id.text, variable);
      return variable;
    };
    const readingOf = (scope: Scope): Reading => ({
      ...base,
      lookup: (source) => {
        const variable = find(scope, source);
        return variable === undefined ? undefined : { kind: "variable", name: variable.name, type: variable.type };
      },
    });
    const valueOf = (variable: Variable): Expression => ({ kind: "variable", name: variable.name, type: variable.type });
    const temporary = (source: string, type: Type): Variable => ({ name: nameFor(source), source: "", type });

    const wholeNumbers = new Set(tags.filter((tag) => tag.tagName.text === "requires").flatMap((tag) => [...tagText(tag).matchAll(/Number\.is(?:Safe)?Integer\((\w+)\)/g)].map((found) => found[1] ?? "")));
    const opening: Statement[] = [];
    const inner = within(top);
    for (const parameter of node.parameters) {
      if (parameter.dotDotDotToken !== undefined) throw new Refusal(parameter, "a rest parameter is not supported yet");
      const type = parameterType(parameter, parsed, ts.isIdentifier(parameter.name) && wholeNumbers.has(parameter.name.text));
      if (ts.isIdentifier(parameter.name)) {
        const variable = declare(top, parameter.name, type);
        parameters.push(variable);
        if (parameter.initializer === undefined) continue;
        const own = (type.kind === "maybe" && !type.null ? type.of : type) satisfies Type;
        const value: Expression = { kind: "choose", test: { kind: "missing", value: valueOf(variable), which: "undefined" }, yes: readExpression(parameter.initializer, readingOf(top), own), no: coerce(valueOf(variable), own, parameter, base), type: own };
        opening.push({ kind: "assign", variable: declare(inner, parameter.name, own), value, declares: true });
        continue;
      }
      const whole = temporary("given", type);
      parameters.push(whole);
      let source = valueOf(whole);
      if (parameter.initializer !== undefined && type.kind === "maybe") {
        const filled = temporary("given", type.of);
        opening.push({ kind: "assign", variable: filled, declares: true, value: { kind: "choose", test: { kind: "missing", value: source, which: "undefined" }, yes: readExpression(parameter.initializer, readingOf(top), type.of), no: unwrap(source, parameter, base), type: type.of } });
        source = valueOf(filled);
      }
      for (const part of unpack(parameter.name, source, readingOf(top))) opening.push({ kind: "assign", variable: declare(inner, part.node, typeOf(part.value)), value: part.value, declares: true });
    }

    const changed = node.body === undefined ? new Set<string>() : changedNames(node.body, false);
    if (node.body !== undefined) refuseSharing(node.body, changed);

    const checkFresh = (source: string, value: ts.Expression): void => {
      if (changed.has(source) && !isFresh(value)) throw new Refusal(value, `\`${source}\` is an array or object this function changes, so it must start as a new one, such as [...list]`);
    };
    const owned = (target: ts.Expression, scope: Scope): Variable => {
      const object = bare(target);
      const variable = ts.isIdentifier(object) ? find(scope, object.text) : undefined;
      if (variable === undefined) throw new Refusal(target, "only an array or object this function created can be changed");
      if (parameters.includes(variable)) throw new Refusal(target, `\`${variable.source}\` belongs to the caller; copy it with ${variable.type.kind === "list" ? `[...${variable.source}]` : `{ ...${variable.source} }`} before changing it`);
      return variable;
    };

    const readAssignment = (target: ts.Expression, scope: Scope, write: (current: () => Expression, type: Type) => Expression, value: ts.Expression | null): Statement => {
      const left = bare(target);
      const own = readingOf(scope);
      const at = value ?? target;
      if (ts.isIdentifier(left)) {
        const variable = find(scope, left.text);
        if (variable === undefined) throw new Refusal(left, `\`${left.text}\` is not a variable of this function`);
        if (value !== null) checkFresh(left.text, value);
        return { kind: "assign", variable, declares: false, value: coerce(write(() => valueOf(variable), variable.type), variable.type, at, own) };
      }
      if (ts.isElementAccessExpression(left) || ts.isPropertyAccessExpression(left)) {
        const variable = owned(left.expression, scope);
        const { type } = variable;
        const of = valueOf(variable);
        if (ts.isElementAccessExpression(left) && isList(type)) {
          const index = readExpression(left.argumentExpression, own, INT);
          const position = place(left);
          return { kind: "put", variable, at: position, index, value: coerce(write(() => ({ kind: "item", at: position, of, index, type: type.item }), type.item), type.item, at, own) };
        }
        if (type.kind === "table") {
          const key: Expression = ts.isPropertyAccessExpression(left) ? { kind: "text", value: left.name.text } : readExpression(left.argumentExpression, own, TEXT);
          const current = (): Expression => ({ kind: "entry", at: place(left), of, key, own: false, type: maybe(type.item, { undefined: true }) });
          return { kind: "assign", variable, declares: false, value: { kind: "table", over: of, entries: [{ key: { kind: "cast", at: place(left), value: key, type: TEXT }, value: coerce(write(current, type.item), type.item, at, own) }], type } };
        }
        if (type.kind === "record" && ts.isPropertyAccessExpression(left)) {
          const name = left.name.text;
          const field = type.fields.find((f) => f.name === name);
          if (field === undefined || type.closed.size > 0) throw new Refusal(left, `\`.${name}\` cannot be changed here`);
          const changedValue = coerce(write(() => fieldOf(of, name, left, own), field.type), field.type, at, own);
          return { kind: "assign", variable, declares: false, value: { kind: "record", type, fields: type.fields.map((f) => ({ name: f.name, value: f.name === name ? changedValue : fieldOf(of, f.name, left, own) })) } };
        }
      }
      throw new Refusal(target, "only a variable, an array item or a field can be assigned");
    };

    const readStep = (expression: ts.Expression, scope: Scope): Statement => {
      const inner = bare(expression);
      const own = readingOf(scope);
      if (ts.isPostfixUnaryExpression(inner) || (ts.isPrefixUnaryExpression(inner) && (inner.operator === ts.SyntaxKind.PlusPlusToken || inner.operator === ts.SyntaxKind.MinusMinusToken))) {
        const operator = inner.operator === ts.SyntaxKind.PlusPlusToken ? "add" : "sub";
        return readAssignment(inner.operand, scope, (current) => ({ kind: "operation", operator, at: place(inner), left: coerce(current(), INT, inner.operand, own), right: ONE }), null);
      }
      if (ts.isBinaryExpression(inner)) {
        if (inner.operatorToken.kind === ts.SyntaxKind.EqualsToken) return readAssignment(inner.left, scope, (_, type) => readExpression(inner.right, own, type), inner.right);
        const operator = COMPOUND.get(inner.operatorToken.kind);
        if (operator === "add") return readAssignment(inner.left, scope, (current) => plus(current(), readExpression(inner.right, own), inner, inner.left, inner.right, own), inner.right);
        if (operator !== undefined)
          return readAssignment(
            inner.left,
            scope,
            (current) => {
              const left = coerce(current(), INT, inner.left, own);
              const right = readExpression(inner.right, own, INT);
              return isBits(operator) ? { kind: "bits", operator, left, right } : { kind: "operation", operator, at: place(inner), left, right };
            },
            inner.right,
          );
      }
      if (ts.isCallExpression(inner)) {
        if (ts.isPropertyAccessExpression(inner.expression)) {
          const object = bare(inner.expression.expression);
          const variable = ts.isIdentifier(object) ? find(scope, object.text) : undefined;
          if (variable !== undefined && isList(variable.type)) {
            if (inner.expression.name.text !== "push") throw new Refusal(inner, `\`.${inner.expression.name.text}()\` is not supported yet; an array can change with push and with list[i] = value`);
            owned(object, scope);
            const [value] = inner.arguments;
            if (value === undefined || inner.arguments.length !== 1 || ts.isSpreadElement(value)) throw new Refusal(inner, "`push` takes one value here");
            return { kind: "push", variable, value: readExpression(value, own, variable.type.item) };
          }
        }
        const value = readExpression(inner, own);
        if (value.kind === "call") return { kind: "evaluate", value };
      }
      throw new Refusal(expression, "this statement is not supported");
    };

    const newLoop = (statement: ts.Statement, over: Loop["over"]): Loop => {
      const loop: Loop = { kind: "loop", at: place(statement), number: loops.length + 1, over, item: null, state: [], growth: [], passed: [], scope: new Map(), exits: false, invariants: [], guesses: [], body: [] };
      loops.push(loop);
      return loop;
    };

    const finishLoop = (loop: Loop, statement: ts.Statement, scope: Scope): Loop => {
      loop.scope = visible(scope);
      if (loop.over.kind === "while" && loop.over.measure.value.kind === "int") loop.over.measure.value = measureOfExit(loop.body);
      loop.exits = loop.over.kind === "while" || mayExit(loop.body);
      loop.state = changedBy(loop.body);
      loop.growth = growthOf(loop.state, loop.body);
      if (loop.over.kind === "while") return loop;
      if (loop.state.includes(loop.over.variable)) throw new Refusal(statement, `the loop changes \`${loop.over.variable.source}\` in its body, so its turns cannot be counted`);
      loop.passed = passedBy(loop.body, loop.state, loop.over.variable);
      return loop;
    };

    const readForOf = (statement: ts.ForOfStatement, outer: Scope): Statement[] => {
      if (statement.awaitModifier !== undefined) throw new Refusal(statement, "`for await` is not supported");
      const list = statement.initializer;
      if (!ts.isVariableDeclarationList(list) || list.declarations[0] === undefined) throw new Refusal(statement, "a loop must declare its own variable");
      if ((list.flags & ts.NodeFlags.BlockScoped) === 0) throw new Refusal(statement, "`var` is not supported; use `let` or `const`");
      const own = readingOf(outer);
      let source = bare(statement.expression);
      let pattern: ts.BindingName = list.declarations[0].name;
      let counter: ts.Identifier | null = null;
      if (ts.isCallExpression(source) && ts.isPropertyAccessExpression(source.expression) && source.expression.name.text === "entries" && ts.isArrayBindingPattern(pattern)) {
        const [first, second] = pattern.elements;
        source = bare(source.expression.expression);
        if (first === undefined || second === undefined || ts.isOmittedExpression(first) || ts.isOmittedExpression(second) || !ts.isIdentifier(first.name)) throw new Refusal(pattern, "this pattern is not supported yet");
        counter = first.name;
        pattern = second.name;
      }
      const before: Statement[] = [];
      let array = unwrap(readExpression(source, own), source, own);
      const type = typeOf(array);
      if (type.kind === "text") throw new Refusal(source, "`of` on a string gives whole characters, not 16-bit units, which is not supported yet");
      if (!isList(type)) throw new Refusal(source, "this must be an array");
      if (array.kind !== "variable") {
        const held = temporary("items", type);
        before.push({ kind: "assign", variable: held, value: array, declares: true });
        array = valueOf(held);
      }
      const scope = within(outer);
      const index: Variable = counter === null ? temporary("turn", INT) : declare(scope, counter, INT);
      const loop = newLoop(statement, { kind: "up", variable: index, from: { kind: "int", value: 0 }, to: { kind: "length", of: array } });
      const body = within(scope);
      const item: Expression = { kind: "item", at: loop.at, of: array, index: valueOf(index), type: type.item };
      const opening = nameParts(pattern, item, body, own);
      loop.item = ts.isIdentifier(pattern) ? pattern.text : null;
      loop.body = [...opening, ...readBlock(statement.statement, body)];
      finishLoop(loop, statement, scope);
      if (array.kind === "variable" && loop.state.some((v) => v.name === (array.kind === "variable" ? array.name : ""))) throw new Refusal(statement, "the loop changes the array it goes through");
      return [...before, loop];
    };

    /** Declares the names of `pattern`, each with its part of `value`. */
    const nameParts = (pattern: ts.BindingName, value: Expression, scope: Scope, own: Reading): Statement[] => {
      if (ts.isIdentifier(pattern)) return [{ kind: "assign", variable: declare(scope, pattern, typeOf(value)), value, declares: true }];
      const held = value.kind === "variable" ? null : temporary("whole", typeOf(value));
      const source = held === null ? value : valueOf(held);
      const parts = unpack(pattern, source, own).map((part): Statement => ({ kind: "assign", variable: declare(scope, part.node, typeOf(part.value)), value: part.value, declares: true }));
      return held === null ? parts : [{ kind: "assign", variable: held, value, declares: true }, ...parts];
    };

    /** The loop as a count from one number to another, or null when it is not one. */
    const readCount = (statement: ts.ForStatement, outer: Scope): Loop | null => {
      const list = statement.initializer;
      const declaration = list !== undefined && ts.isVariableDeclarationList(list) && list.declarations.length === 1 ? list.declarations[0] : undefined;
      const test = statement.condition === undefined ? undefined : bare(statement.condition);
      const step = statement.incrementor === undefined ? undefined : bare(statement.incrementor);
      if (declaration?.initializer === undefined || test === undefined || step === undefined || !ts.isBinaryExpression(test) || !ts.isIdentifier(declaration.name) || ((list as ts.VariableDeclarationList).flags & ts.NodeFlags.BlockScoped) === 0) return null;
      const source = declaration.name.text;
      const left = bare(test.left);
      const token = test.operatorToken.kind;
      if (!ts.isIdentifier(left) || left.text !== source || ![ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken].includes(token)) return null;
      const scope = within(outer);
      const variable = declare(scope, declaration.name, INT);
      const change = readStep(step, scope);
      const up = token === ts.SyntaxKind.LessThanToken || token === ts.SyntaxKind.LessThanEqualsToken;
      const { value } = change.kind === "assign" && change.variable === variable ? change : { value: null };
      if (value?.kind !== "operation" || value.operator !== (up ? "add" : "sub") || value.left.kind !== "variable" || value.left.name !== variable.name || value.right.kind !== "int" || value.right.value !== 1) return null;
      const limit = readExpression(test.right, readingOf(scope), INT);
      if (readsOf(limit).some((r) => r.name === variable.name)) return null;
      const exact = token === ts.SyntaxKind.LessThanToken || token === ts.SyntaxKind.GreaterThanToken;
      const to: Expression = exact ? limit : { kind: "operation", operator: up ? "add" : "sub", at: place(step), left: limit, right: ONE };
      const count = loops.length;
      const loop = newLoop(statement, { kind: up ? "up" : "down", variable, from: readExpression(declaration.initializer, readingOf(outer), INT), to });
      loop.body = readBlock(statement.statement, within(scope));
      const state = changedBy(loop.body);
      if (state.includes(variable) || readsOf(limit).some((r) => state.some((v) => v.name === r.name) && !(r.length && !mayThrowAway(loop.body, r.name)))) {
        loops.length = count;
        return null;
      }
      return finishLoop(loop, statement, scope);
    };

    const readWhile = (statement: ts.WhileStatement | ts.ForStatement, outer: Scope): Statement[] => {
      const scope = within(outer);
      const before: Statement[] = [];
      if (ts.isForStatement(statement) && statement.initializer !== undefined) {
        if (!ts.isVariableDeclarationList(statement.initializer)) throw new Refusal(statement, "a loop must declare its own variable");
        before.push(...readDeclarations(statement.initializer, scope));
      }
      const condition = ts.isForStatement(statement) ? statement.condition : statement.expression;
      const own = readingOf(scope);
      const test: Expression = condition === undefined ? { kind: "bool", value: true } : readTest(condition, own);
      const loop = newLoop(statement, { kind: "while", test, measure: { at: place(statement), value: measureOf(test) } });
      const step = ts.isForStatement(statement) && statement.incrementor !== undefined ? splitCommas(statement.incrementor).map((part) => readStep(part, scope)) : [];
      const finish = (statements: Statement[]): Statement[] => statements.flatMap((s): Statement[] => (s.kind === "continue" ? [...step, s] : s.kind === "if" ? [{ ...s, yes: finish(s.yes), no: finish(s.no) }] : [s]));
      loop.body = [...finish(readBlock(statement.statement, within(scope))), ...step];
      return [...before, finishLoop(loop, statement, scope)];
    };

    const splitCommas = (node: ts.Expression): ts.Expression[] => {
      const inner = bare(node);
      return ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.CommaToken ? [...splitCommas(inner.left), ...splitCommas(inner.right)] : [inner];
    };

    const readBlock = (statement: ts.Statement, scope: Scope): Statement[] => (ts.isBlock(statement) ? statement.statements.flatMap((s) => readStatement(s, scope)) : readStatement(statement, scope));

    const readDeclarations = (list: ts.VariableDeclarationList, scope: Scope): Statement[] => {
      if ((list.flags & ts.NodeFlags.BlockScoped) === 0) throw new Refusal(list, "`var` is not supported; use `let` or `const`");
      return list.declarations.flatMap((declaration): Statement[] => {
        const annotation = declaration.type ?? ts.getJSDocType(declaration);
        const type = annotation === undefined ? null : readType(annotation, declaration, { project, parsed, whole: true });
        if (declaration.initializer === undefined) {
          if (type?.kind === "maybe" && type.undefined && ts.isIdentifier(declaration.name)) return [{ kind: "assign", variable: declare(scope, declaration.name, type), value: { ...NOTHING, type } as Expression, declares: true }];
          throw new Refusal(declaration, "a variable must start with a value");
        }
        const own = readingOf(scope);
        const value = readExpression(declaration.initializer, own, type);
        if (!ts.isIdentifier(declaration.name)) return nameParts(declaration.name, value, scope, own);
        checkFresh(declaration.name.text, declaration.initializer);
        const constant = (list.flags & ts.NodeFlags.Const) !== 0 && !changed.has(declaration.name.text);
        const settled = type ?? (constant ? typeOf(value) : widen(typeOf(value)));
        if (JSON.stringify(settled).includes('"never"') && (value.kind === "list" || value.kind === "table" || value.kind === "nothing")) throw new Refusal(declaration.initializer, value.kind === "nothing" ? "this needs a type, such as Int | null" : "this empty array needs a type, such as Int[]");
        return [{ kind: "assign", variable: declare(scope, declaration.name, settled), value: coerce(value, settled, declaration.initializer, own), declares: true }];
      });
    };

    const readSwitch = (statement: ts.SwitchStatement, outer: Scope): Statement[] => {
      const own = readingOf(outer);
      const before: Statement[] = [];
      let subject = readExpression(statement.expression, own);
      if (subject.kind !== "variable") {
        const held = temporary("subject", typeOf(subject));
        before.push({ kind: "assign", variable: held, value: subject, declares: true });
        subject = valueOf(held);
      }
      const { clauses } = statement.caseBlock;
      const build = (i: number, earlier: Expression[]): Statement[] => {
        const tests = [...earlier];
        const clause = clauses[i];
        if (clause === undefined) return [];
        if (ts.isDefaultClause(clause) && i !== clauses.length - 1) throw new Refusal(clause, "`default` must be the last case");
        if (ts.isCaseClause(clause)) {
          const compared = ts.factory.createStrictEquality(statement.expression, clause.expression);
          ts.setTextRange(compared, clause.expression);
          tests.push(readExpression(compared, { ...own, place: () => place(clause.expression), known: new Map([[statement.expression, subject]]) }));
          if (clause.statements.length === 0) return build(i + 1, tests);
        }
        const inner = clause.statements.length === 1 && clause.statements[0] !== undefined && ts.isBlock(clause.statements[0]) ? [...clause.statements[0].statements] : [...clause.statements];
        const last = inner.at(-1);
        const ends = last !== undefined && ts.isBreakStatement(last);
        const scope = within(outer);
        const body = (ends ? inner.slice(0, -1) : inner).flatMap((s) => {
          const leaves = (node: ts.Node): boolean => (ts.isBreakStatement(node) && node.label === undefined) || (!ts.isForStatement(node) && !ts.isForOfStatement(node) && !ts.isWhileStatement(node) && !ts.isSwitchStatement(node) && ts.forEachChild(node, (child) => leaves(child) || undefined) === true);
          if (leaves(s)) throw new Refusal(s, "`break` is supported only at the end of a case");
          return readStatement(s, scope);
        });
        if (!ends && i !== clauses.length - 1 && !alwaysLeaves(body)) throw new Refusal(clause, "a case that runs on into the next one is not supported; end it with `break` or `return`");
        if (ts.isDefaultClause(clause)) return body;
        const [first, ...others] = tests;
        return first === undefined ? body : [{ kind: "if", test: others.reduce((left, right) => ({ kind: "or", left, right }), first), yes: body, no: build(i + 1, []) }];
      };
      return [...before, ...build(0, [])];
    };

    let depth = 0;
    const readStatement = (statement: ts.Statement, scope: Scope): Statement[] => {
      if (ts.isEmptyStatement(statement)) return [];
      if (ts.isBlock(statement)) return readBlock(statement, within(scope));
      if (ts.isVariableStatement(statement)) return readDeclarations(statement.declarationList, scope);
      if (ts.isExpressionStatement(statement)) return [readStep(statement.expression, scope)];
      if (ts.isReturnStatement(statement)) {
        if (statement.expression !== undefined) return [{ kind: "return", value: readExpression(statement.expression, readingOf(scope), declaredResult) }];
        return [{ kind: "return", value: coerce(NOTHING, declaredResult ?? typeOf(NOTHING), statement, base) }];
      }
      if (ts.isIfStatement(statement)) {
        const test = readTest(statement.expression, readingOf(scope));
        const yes = readBlock(statement.thenStatement, within(scope));
        return [{ kind: "if", test, yes, no: statement.elseStatement === undefined ? [] : readBlock(statement.elseStatement, within(scope)) }];
      }
      if (ts.isSwitchStatement(statement)) return readSwitch(statement, scope);
      if (ts.isForStatement(statement) || ts.isForOfStatement(statement) || ts.isWhileStatement(statement)) {
        depth++;
        try {
          if (ts.isForOfStatement(statement)) return readForOf(statement, scope);
          const count = ts.isForStatement(statement) ? readCount(statement, scope) : null;
          return count === null ? readWhile(statement as ts.ForStatement | ts.WhileStatement, scope) : [count];
        } finally {
          depth--;
        }
      }
      if (ts.isDoStatement(statement)) throw new Refusal(statement, "`do` is not supported yet; use `while`");
      if (ts.isThrowStatement(statement)) return [{ kind: "throw", at: place(statement) }];
      if (ts.isBreakStatement(statement) || ts.isContinueStatement(statement)) {
        if (statement.label !== undefined || depth === 0) throw new Refusal(statement, "a label is not supported");
        return [{ kind: ts.isBreakStatement(statement) ? "break" : "continue" }];
      }
      throw new Refusal(statement, "this statement is not supported");
    };

    const annotation = node.type ?? (/\.[cm]?js$/.test(parsed.file) ? ts.getJSDocReturnType(host) : undefined);
    const readResult = (): Type | null => {
      if (annotation === undefined) return null;
      if (annotation.kind === ts.SyntaxKind.VoidKeyword || (ts.isTypePredicateNode(annotation) && annotation.assertsModifier !== undefined)) return typeOf(NOTHING);
      return ts.isTypePredicateNode(annotation) ? BOOL : readType(annotation, node, { project, parsed, whole: true });
    };
    const declaredResult = readResult();

    const requires: Expression[] = [];
    for (const tag of tags) {
      if (LATER.has(tag.tagName.text)) throw new Refusal(tag, `\`@${tag.tagName.text}\` is not supported yet`);
      if (tag.tagName.text === "requires") requires.push(readRule(tagText(tag), tag, place(tag), readingOf(top)));
    }

    if (node.body === undefined) throw new Refusal(host, "this function has no body");
    const body: Statement[] = [...opening, ...(ts.isBlock(node.body) ? readBlock(node.body, within(inner)) : [{ kind: "return", value: readExpression(node.body, readingOf(inner), declaredResult) } satisfies Statement])];
    if (!alwaysLeaves(body)) {
      if (declaredResult?.kind !== "maybe" || !declaredResult.undefined) throw new Refusal(host, "this function can end without returning a value");
      body.push({ kind: "return", value: { ...NOTHING, type: declaredResult } as Expression });
    }
    const result = declaredResult ?? settleReturns(body, host, base);
    return { id: idOf(name), name, file: parsed.file, at, parameters, result, requires, throws: tags.some((tag) => tag.tagName.text === "throws"), assumed: null, body, loops };
  };

  return { functions, read, reading };
};

const alwaysLeaves = (statements: Statement[]): boolean => statements.some((s) => s.kind === "return" || s.kind === "throw" || s.kind === "break" || s.kind === "continue" || (s.kind === "if" && alwaysLeaves(s.yes) && alwaysLeaves(s.no)) || (s.kind === "loop" && s.over.kind === "while" && s.over.test.kind === "bool" && s.over.test.value && !breaks(s.body)));

const breaks = (statements: Statement[]): boolean => statements.some((s) => s.kind === "break" || (s.kind === "if" && (breaks(s.yes) || breaks(s.no))));

/** Finds the one type of every return, and writes each return as that type. */
const settleReturns = (body: Statement[], host: ts.Node, reading: Reading): Type => {
  const returns: Array<Extract<Statement, { kind: "return" }>> = [];
  const collect = (list: Statement[]): void => {
    for (const s of list) {
      if (s.kind === "return") returns.push(s);
      else if (s.kind === "if") {
        collect(s.yes);
        collect(s.no);
      } else if (s.kind === "loop") collect(s.body);
    }
  };
  collect(body);
  let type: Type = NEVER;
  for (const s of returns) {
    const joined = join(type, typeOf(s.value));
    if (joined === null) throw new Refusal(host, "every return must give the same type");
    type = joined;
  }
  for (const s of returns) s.value = coerce(s.value, type, host, reading);
  return type;
};

/** Refuses a file that gives `Math`, `Int` or another name of JavaScript a meaning of its own, which every function in it would then use. */
const refuseOwnMeaning = (tree: ts.SourceFile): void => {
  const reserved = new Set(["Math", "Number", "Array", "Object", "String", "Boolean", "undefined"]);
  for (const statement of tree.statements) {
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === "Int" && statement.type.kind !== ts.SyntaxKind.NumberKeyword) throw new Refusal(statement, "this file gives `Int` another meaning");
    const names = ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((d) => d.name) : ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement) ? [statement.name] : [];
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
    const imported = bindings === undefined ? [] : [bindings.name, ...(bindings.namedBindings === undefined ? [] : ts.isNamedImports(bindings.namedBindings) ? bindings.namedBindings.elements.map((e) => e.name) : [bindings.namedBindings.name])];
    const own = [...names, ...imported].find((name) => name !== undefined && reserved.has(name.getText(tree)));
    if (own !== undefined) throw new Refusal(statement, `this file gives \`${own.getText(tree)}\` another meaning`);
  }
};

/** Reads the functions of `parsed` that carry a tag or are in `wanted`; one that cannot be read lands in `refused`. */
export const readFunctions = (source: Source, parsed: Parsed, wanted: Set<string>, refused: Refused[]): Fn[] =>
  declaredFunctions(parsed.tree).flatMap((declared) => {
    const marked = ts.getJSDocTags(declared.host).some((tag) => MARKS.has(tag.tagName.text));
    if (!marked && !wanted.has(declared.name)) return [];
    try {
      refuseOwnMeaning(parsed.tree);
      const node = declared.host as Found["node"];
      const fn = source.read({ parsed, name: declared.name, node }, node);
      return fn === null ? [] : [fn];
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      refused.push({ name: declared.name, at: parsed.place(error.node), reason: error.message });
      return [];
    }
  });

/** The names of every function at the top of `parsed`. */
export const functionNames = (parsed: Parsed): string[] => declaredFunctions(parsed.tree).map((declared) => declared.name);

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
