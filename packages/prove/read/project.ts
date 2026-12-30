/** @file The files a proof reads, and what a name in one of them stands for, followed through imports. */

import { readFileSync } from "node:fs";
import ts from "typescript";
import type { Place } from "../form.ts";

/** A part of the source the tool does not read, and why. */
export class Refusal extends Error {
  readonly node: ts.Node;
  constructor(node: ts.Node, reason: string) {
    super(reason);
    this.node = node;
  }
}

/** A parsed file and the places its report names. */
export interface Parsed {
  file: string;
  tree: ts.SourceFile;
  /** The library functions this file imports, by the name it gives them. */
  imports: Map<string, string>;
  place: (node: ts.Node) => number;
}

/** What a top-level name stands for. */
export type Declaration = ts.FunctionDeclaration | ts.VariableDeclaration | ts.TypeAliasDeclaration | ts.InterfaceDeclaration | ts.ClassDeclaration | ts.JSDocTypedefTag;

/** What is looked for under a name: one name can be a constant and a type at once. */
export type Sort = "type" | "value";

/** A declaration, and the file it is in. */
export interface Found {
  parsed: Parsed;
  name: string;
  node: Declaration;
}

/** The files read so far. */
export interface Project {
  places: Place[];
  /** Whether `number` is taken as `Int`, as a survey does. */
  wholeNumbers: boolean;
  load: (file: string) => Parsed;
  find: (parsed: Parsed, name: string, sort: Sort) => Found | null;
  /** The name `name` of the module `specifier`, as `parsed` imports it. */
  findIn: (parsed: Parsed, specifier: string, name: string, sort: Sort) => Found | null;
}

const LIBRARY = "@lightstart/prove";

const OPTIONS: ts.CompilerOptions = { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true, allowImportingTsExtensions: true, noEmit: true };

/** Parses `text`, or throws when it is not valid TypeScript or JavaScript. */
export const parseFile = (file: string, text: string, places: Place[]): Parsed => {
  const script = /\.[cm]?js$/.test(file);
  const tree = ts.createSourceFile(file, text, { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseAll }, true, script ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const errors = (tree as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  const place = (node: ts.Node): number => {
    const own = node.getSourceFile() as ts.SourceFile | undefined;
    const at = own === tree ? node : tree;
    const { line, character } = tree.getLineAndCharacterOfPosition(at.getStart(tree));
    return places.push({ file, line: line + 1, column: character + 1, text: at === tree ? "" : node.getText(tree).replace(/\s+/g, " ") }) - 1;
  };
  const first = errors[0];
  if (first !== undefined) {
    const { line } = tree.getLineAndCharacterOfPosition(first.start ?? 0);
    throw new SyntaxError(`${file}:${String(line + 1)}: ${ts.flattenDiagnosticMessageText(first.messageText, " ")}`);
  }
  const imports = new Map<string, string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== LIBRARY) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) imports.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return { file, tree, imports, place };
};

/** The tags of every comment before a statement. TypeScript's own helper gives only the last comment, and several may stand there. */
const tagsOf = (tree: ts.SourceFile): ts.JSDocTag[] =>
  [...tree.statements, tree.endOfFileToken]
    .flatMap((node) => (node as ts.Node & { jsDoc?: ts.JSDoc[] }).jsDoc ?? [])
    .flatMap((doc) => [...(doc.tags ?? [])]);

/** What this file itself declares as `name`. */
const declared = (parsed: Parsed, name: string, sort: Sort): Declaration | null => {
  for (const statement of parsed.tree.statements) {
    if (sort === "value" && ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
    if (sort === "type" && (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name) return statement;
    if (sort === "value" && ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name) && declaration.name.text === name) return declaration;
  }
  if (sort === "value") return null;
  return (
    tagsOf(parsed.tree)
      .filter(ts.isJSDocTypedefTag)
      .find((tag) => tag.name !== undefined && ts.isIdentifier(tag.name) && tag.name.text === name) ?? null
  );
};

/** A project with no file read yet. */
export const createProject = (places: Place[], wholeNumbers = false): Project => {
  const files = new Map<string, Parsed>();
  const load = (file: string): Parsed => {
    const known = files.get(file);
    if (known !== undefined) return known;
    const parsed = parseFile(file, readFileSync(file, "utf8"), places);
    files.set(file, parsed);
    return parsed;
  };
  const findIn = (parsed: Parsed, specifier: string, name: string, sort: Sort, depth = 0): Found | null => {
    if (specifier === LIBRARY || depth > 20) return null;
    const file = ts.resolveModuleName(specifier, parsed.file, OPTIONS, ts.sys).resolvedModule?.resolvedFileName;
    if (file === undefined || !/\.[cm]?[jt]s$/.test(file)) return null;
    let target: Parsed;
    try {
      target = load(ts.sys.realpath?.(file) ?? file);
    } catch {
      return null;
    }
    return findFrom(target, name, sort, depth + 1);
  };
  const findFrom = (parsed: Parsed, name: string, sort: Sort, depth: number): Found | null => {
    const own = declared(parsed, name, sort);
    if (own !== null) return { parsed, name, node: own };
    for (const statement of parsed.tree.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const bindings = statement.importClause?.namedBindings;
        const element = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.find((e) => e.name.text === name) : undefined;
        if (element !== undefined) return findIn(parsed, statement.moduleSpecifier.text, (element.propertyName ?? element.name).text, sort, depth);
      }
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
        if (statement.exportClause === undefined) {
          const found = findIn(parsed, statement.moduleSpecifier.text, name, sort, depth);
          if (found !== null) return found;
        } else if (ts.isNamedExports(statement.exportClause)) {
          const element = statement.exportClause.elements.find((e) => e.name.text === name);
          if (element !== undefined) return findIn(parsed, statement.moduleSpecifier.text, (element.propertyName ?? element.name).text, sort, depth);
        }
      }
    }
    for (const tag of tagsOf(parsed.tree)) {
      if (!ts.isJSDocImportTag(tag) || !ts.isStringLiteral(tag.moduleSpecifier)) continue;
      const bindings = tag.importClause?.namedBindings;
      const element = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.find((e) => e.name.text === name) : undefined;
      if (element !== undefined) return findIn(parsed, tag.moduleSpecifier.text, (element.propertyName ?? element.name).text, sort, depth);
    }
    return null;
  };
  return { places, wholeNumbers, load, find: (parsed, name, sort) => findFrom(parsed, name, sort, 0), findIn: (parsed, specifier, name, sort) => findIn(parsed, specifier, name, sort) };
};
