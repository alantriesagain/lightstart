/**
 * @file A `rules/` folder at the top of a package, or in its `src/`, holds
 * logic that only takes values and answers values. This reports what reaches
 * outside of them. TypeScript itself says what a name refers to: a file is
 * read alone and without a library, so a name it cannot find is a global.
 */

import { posix } from "node:path";
import { defineRule } from "../define.js";
import ts from "../parse/typescript.js";

/** @import { Identifier, Node } from "typescript" */
/** @import { ProjectModel } from "../types.ts" */

/** @typedef {(node: Node, message: string) => void} Report */

const PURE_GLOBALS = new Set([
  "undefined", "NaN", "Infinity", "arguments", "Object", "Array", "String", "Number", "Boolean", "BigInt", "Math", "JSON",
  "Map", "Set", "WeakMap", "WeakSet", "RegExp", "Error", "TypeError", "RangeError", "SyntaxError", "parseInt", "parseFloat", "isNaN", "isFinite",
  "structuredClone", "ArrayBuffer", "DataView", "Uint8Array", "Uint8ClampedArray", "Int8Array", "Uint16Array", "Int16Array",
  "Uint32Array", "Int32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI",
]);
const LOCALE_METHODS = new Set(["localeCompare", "toLocaleString", "toLocaleUpperCase", "toLocaleLowerCase", "toLocaleDateString", "toLocaleTimeString"]);

/**
 * The `rules/` folder `file` belongs to, or null when it is not one of its sources.
 * @param {ProjectModel} ctx
 * @param {string} file
 */
const rulesFolder = (ctx, file) => {
  if (!/\.m?[jt]s$/.test(file) || /\.(?:proof|test|d)\.m?[jt]s$/.test(file)) return null;
  if (ctx.config.check?.ignore?.some((prefix) => file.startsWith(prefix))) return null;
  for (const { index } of file.matchAll(/(?<=^|\/)rules\//g)) {
    const owner = file.slice(0, index).replace(/(?<=^|\/)src\/$/, "");
    if (owner === "" || ctx.read(`${owner}package.json`) !== null) return file.slice(0, index + "rules/".length);
  }
  return null;
};

/**
 * Whether an import or export brings only types, and so loads nothing when the program runs.
 * @param {import("typescript").ImportDeclaration | import("typescript").ExportDeclaration} node
 */
const isErased = (node) => {
  const clause = ts.isImportDeclaration(node) ? node.importClause : node;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (ts.isImportClause(clause) && clause.name) return false;
  const names = ts.isImportClause(clause) ? clause.namedBindings : clause.exportClause;
  return names !== undefined && (ts.isNamedImports(names) || ts.isNamedExports(names)) && names.elements.length > 0 && names.elements.every((name) => name.isTypeOnly);
};

/**
 * A checker that knows `file` and nothing else.
 * @param {string} file
 * @param {string} source
 */
const readAlone = (file, source) => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const program = ts.createProgram([file], { noLib: true, noResolve: true, allowJs: true, types: [], target: ts.ScriptTarget.Latest }, {
    getSourceFile: (name) => (name === file ? sf : undefined),
    getDefaultLibFileName: () => "",
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (name) => name === file,
    readFile: () => undefined,
  });
  return { sf, checker: program.getTypeChecker() };
};

/**
 * Whether an identifier only names a member, a declaration or a label, and reads nothing.
 * @param {Identifier} node
 */
const isName = (node) => {
  const at = /** @type {Node & { name?: Node, propertyName?: Node, label?: Node }} */ (node.parent);
  return !ts.isShorthandPropertyAssignment(at) && (at.name === node || at.propertyName === node || at.label === node);
};

/**
 * Whether the use of `Math` leaves `Math.random` out for certain.
 * @param {Identifier} node
 */
const withoutRandom = (node) => {
  const at = node.parent;
  if (ts.isPropertyAccessExpression(at)) return at.name.text !== "random";
  if (ts.isElementAccessExpression(at)) return ts.isStringLiteralLike(at.argumentExpression) && at.argumentExpression.text !== "random";
  return ts.isVariableDeclaration(at) && ts.isObjectBindingPattern(at.name) && at.name.elements.every((one) => !one.dotDotDotToken && (one.propertyName ?? one.name).getText() !== "random");
};

/**
 * @param {Node} node
 * @param {import("typescript").ModifierSyntaxKind} kind
 */
const hasModifier = (node, kind) => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

/**
 * @param {string} file
 * @param {string} folder
 * @param {string} source
 * @param {Report} report
 */
const findImpure = (file, folder, source, report) => {
  const { sf, checker } = readAlone(file, source);
  const isInside = (/** @type {string} */ spec) => spec === "@lightstart/prove" || (spec.startsWith(".") && posix.join(posix.dirname(file), spec).startsWith(folder));

  /** @param {Identifier} node */
  const isDeclared = (node) => {
    const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    return (symbol?.declarations ?? []).some((declaration) => !(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient));
  };

  /** @param {Node} node */
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec) && !isErased(node) && !isInside(spec.text))
        report(node, `a rule ${ts.isImportDeclaration(node) ? "imports" : "re-exports"} "${spec.text}": only files of this rules folder and \`@lightstart/prove\` may be loaded here`);
      return;
    }
    if (ts.isHeritageClause(node)) {
      if (node.token === ts.SyntaxKind.ExtendsKeyword) for (const type of node.types) visit(type.expression);
      return;
    }
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      if (isName(node) || isDeclared(node)) return;
      if (!PURE_GLOBALS.has(node.text)) report(node, `\`${node.text}\` is outside what a rule may use: pass the value in as a parameter`);
      else if (node.text === "Math" && !withoutRandom(node)) report(node, "`Math.random` answers differently each time: pass the random value in as a parameter, and use `Math` as `Math.max`");
      return;
    }
    if (hasModifier(node, ts.SyntaxKind.AsyncKeyword)) report(node, "`async` answers later: a rule answers its value directly");
    if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) report(node, "`await` waits for something outside: pass the value in as a parameter");
    if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) report(node, "`import.meta` is outside what a rule may use: pass the value in as a parameter");
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression.text : "";
      if (callee.kind === ts.SyntaxKind.ImportKeyword) report(node, "`import()` loads a file while the rule runs: import it at the top");
      if (LOCALE_METHODS.has(method)) report(node, `\`${method}\` depends on the machine's language or time zone`);
    }
    ts.forEachChild(node, visit);
  };

  for (const statement of sf.statements) {
    if (hasModifier(statement, ts.SyntaxKind.DeclareKeyword)) continue;
    if (ts.isVariableStatement(statement) && !(statement.declarationList.flags & ts.NodeFlags.Const))
      for (const declaration of statement.declarationList.declarations) report(declaration, `\`${declaration.name.getText()}\` keeps a value between calls, which can change an answer: use \`const\` or move it into the function`);
    visit(statement);
  }
};

export default defineRule({
  severity: "error",
  description: "a rules/ folder holds logic that only takes values and answers values: nothing from the page, the network, files, the clock, chance or an earlier call",
  why: "such a function answers the same for the same input, so it is tested in one line, replayed, moved to a worker or a server and compiled to a binary, and `light prove` can prove it",
  appliesTo: { when: (ctx) => ctx.files().some((file) => rulesFolder(ctx, file) !== null) },
  check(ctx) {
    for (const file of ctx.files()) {
      const folder = rulesFolder(ctx, file);
      const source = folder === null ? null : ctx.read(file);
      if (folder !== null && source !== null) findImpure(file, folder, source, (node, message) => ctx.report({ file, offset: node.getStart(), message }));
    }
  },
});
