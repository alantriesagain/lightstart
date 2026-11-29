/**
 * One lint of one project, as the command does it: the project context, the
 * styles the project names, the walk, the corpus rules, the documents `docs`
 * names under the base style, and findings with their line and column
 * resolved.
 */

import { pathToFileURL } from "node:url";
import { createContext } from "@lightstart/light/check/context.js";
import { collectDocSegments, collectLocaleSegments, lintProject } from "./project.js";
import { loadStyles } from "./styles/index.js";

/** @import { Finding, ProseConfig, Rule, Voice } from "./types.ts" */
/** @import { ContentRecord } from "./project.js" */

/**
 * The model schemas a project's `src/models/` holds, as the fields a record
 * lints by: each module's `schema` when it exports a model, else the object
 * itself.
 * @param {ReturnType<typeof createContext>} ctx
 * @returns {Promise<Record<string, { $prose?: string[], $localized?: string[] }>>}
 */
export const loadSchemas = async (ctx) => {
  /** @type {Record<string, { $prose?: string[], $localized?: string[] }>} */
  const schemas = {};
  for (const file of ctx.files().filter((f) => /^src\/models\/[^/]+\.(?:js|ts)$/.test(f) && !/\.test\.(?:js|ts)$/.test(f))) {
    const name = (file.split("/").pop() ?? "").replace(/\.(?:js|ts)$/, "");
    try {
      const module = /** @type {{ default?: { schema?: unknown } }} */ (await import(`${pathToFileURL(`${ctx.projectDir}/${file}`).href}?mtime=${String(Date.now())}`));
      const value = module.default?.schema ?? module.default;
      if (value && typeof value === "object") schemas[name] = /** @type {{ $prose?: string[], $localized?: string[] }} */ (value);
    } catch {
      continue;
    }
  }
  return schemas;
};

/**
 * @param {{ projectDir: string, only?: string[] | null, context?: ReturnType<typeof createContext>, schemas?: Record<string, { $prose?: string[], $localized?: string[] }> }} options
 * @returns {Promise<{ records: ContentRecord[], findings: Finding[], rules: Rule[], voice: Record<string, Voice>, config: ProseConfig, warnings: string[], context: ReturnType<typeof createContext>, schemas: Record<string, { $prose?: string[], $localized?: string[] }> }>}
 */
export const runProse = async ({ projectDir, only = null, context, schemas }) => {
  const ctx = context ?? createContext({ projectDir });
  const config = /** @type {ProseConfig} */ (ctx.config.prose ?? {});
  const { style, warnings } = await loadStyles({ projectDir, config });
  const locales = await collectLocaleSegments(ctx);
  const docs = collectDocSegments(ctx, { config });
  for (const entry of docs.missing) warnings.push(`docs: no file matches ${entry}`);
  const docRules = docs.segments.length ? (await loadStyles({ projectDir, config: { ...config, styles: ["base"] } })).style.rules : [];
  const modelSchemas = schemas ?? (await loadSchemas(ctx));
  const { records, findings } = lintProject(ctx, { rules: style.rules, config, only, locales, docs: docs.segments, docRules, schemas: modelSchemas });
  for (const finding of findings) {
    const { line, col } = ctx.lineAt(finding.file, finding.offset);
    finding.line = line;
    finding.col = col;
  }
  return { records, findings, rules: style.rules, voice: style.voice ?? {}, config, warnings, context: ctx, schemas: modelSchemas };
};

const useColor = () => process.stdout.isTTY && !process.env.NO_COLOR;
/** @type {(code: string, text: string) => string} */
const paint = (code, text) => (useColor() ? `\x1b[${code}m${text}\x1b[0m` : text);

/** @param {Finding} finding */
export const formatFinding = (finding) => {
  const level = finding.level === "error" ? paint("31", "error") : finding.level === "warning" ? paint("33", "warn ") : paint("36", "hint ");
  return `[prose] ${finding.file}:${finding.line ?? 0}:${finding.col ?? 0}  ${level}  ${finding.message}  ${paint("90", `(${finding.ruleId})`)}`;
};

/**
 * @param {Finding[]} findings
 * @param {{ records: number, durationMs: number }} stats
 */
export const formatSummary = (findings, { records, durationMs }) => {
  const errors = findings.filter((f) => f.level === "error").length;
  const warnings = findings.filter((f) => f.level === "warning").length;
  const hints = findings.length - errors - warnings;
  const seconds = (durationMs / 1000).toFixed(1);
  if (!findings.length) return paint("32", `✓ prose passed: ${records} records, 0 findings (${seconds}s)`);
  const parts = [];
  if (errors) parts.push(paint("31", `${errors} error${errors === 1 ? "" : "s"}`));
  if (warnings) parts.push(paint("33", `${warnings} warning${warnings === 1 ? "" : "s"}`));
  if (hints) parts.push(paint("36", `${hints} hint${hints === 1 ? "" : "s"}`));
  return `${errors ? paint("31", "✗") : paint("33", "!")} ${parts.join(", ")}: ${records} records (${seconds}s)`;
};
