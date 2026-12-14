/**
 * @file @lightstart/webmcp
 * One adapter over WebMCP: a page registers tools an agent can call without
 * touching `document.modelContext` or `window.toolManager` itself. Inputs are
 * declared as `T` fields (or JSON Schema), and every call is checked before
 * `execute` runs, since Chromium checks nothing and any agent may call.
 */

import { checkJson, fromJsonSchema, toJsonSchema } from "@lightstart/light/types/json-schema";

/**
 * @typedef {object} ToolAnnotations
 * @property {boolean} [readOnly] May run without asking the person
 * @property {boolean} [consequential] Always asks the person first
 * @property {boolean} [untrustedContent] The output may carry injected text
 */

/**
 * @typedef {object} ToolExecuteOptions
 * @property {AbortSignal} signal Aborted when the call or the registration is over
 */

/**
 * @typedef {object} Tool
 * @property {string} name 1-128 chars: `A-Z a-z 0-9 _ - .`
 * @property {string} [title] A person-facing name
 * @property {string} description The model-facing description of the tool
 * @property {unknown} input A `T` fields record, a `T` descriptor, or a JSON Schema object
 * @property {unknown} [output] The same forms, for the value `execute` answers
 * @property {ToolAnnotations} [annotations] Hints the agent reads
 * @property {(input: unknown, options: ToolExecuteOptions) => unknown | Promise<unknown>} execute
 */

/**
 * @typedef {object} ToolApi
 * @property {(tool: unknown, options: { signal: AbortSignal }) => unknown} registerTool
 */

/** @typedef {{ kind: "v1" | "v2", registerTool: (tool: unknown, options: { signal: AbortSignal }) => unknown }} ChosenApi */

const NAME = /^[A-Za-z0-9_.-]{1,128}$/;

const JSON_SCHEMA_KEYWORDS = new Set([
  "$schema",
  "$id",
  "$comment",
  "$ref",
  "type",
  "enum",
  "const",
  "title",
  "description",
  "default",
  "examples",
  "format",
  "nullable",
  "oneOf",
  "anyOf",
  "allOf",
  "not",
  "if",
  "then",
  "else",
  "properties",
  "patternProperties",
  "additionalProperties",
  "required",
  "dependentRequired",
  "items",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
]);

const globals = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {unknown} value
 * @returns {value is { $type: string }}
 */
const isDescriptor = (value) => isObject(value) && typeof value.$type === "string";

/**
 * @param {unknown} value
 * @returns {value is ToolApi}
 */
const isToolApi = (value) => isObject(value) && typeof value.registerTool === "function";

/** @param {unknown} value @returns {value is { problem: string }} */
const isProblem = (value) => isObject(value) && typeof value.problem === "string" && Object.keys(value).length === 1;

/** @returns {ToolApi | null} */
const modelContextApi = () => {
  const document = globals.document;
  if (!isObject(document)) return null;
  const context = document.modelContext;
  return isToolApi(context) ? context : null;
};

/** @returns {ToolApi | null} */
const toolManagerApi = () => {
  const window = globals.window;
  if (!isObject(window)) return null;
  const manager = window.toolManager;
  return isToolApi(manager) ? manager : null;
};

/**
 * The WebMCP API this page offers: `window.toolManager` when it exists (the
 * redesign), else `document.modelContext`, else `null`.
 *
 * @returns {ChosenApi | null}
 */
const chooseApi = () => {
  const manager = toolManagerApi();
  if (manager !== null)
    return { kind: "v2", registerTool: (tool, options) => manager.registerTool(tool, options) };
  const context = modelContextApi();
  if (context !== null)
    return { kind: "v1", registerTool: (tool, options) => context.registerTool(tool, options) };
  return null;
};

/**
 * Whether this page can register async tools.
 *
 * @returns {boolean}
 */
export const webmcpAvailable = () => toolManagerApi() !== null || modelContextApi() !== null;

/**
 * @param {unknown} schema
 * @param {string} toolName
 * @param {string} part
 * @returns {Record<string, unknown>}
 */
const schemaOrThrow = (schema, toolName, part) => {
  const converted = toJsonSchema(schema);
  if (isProblem(converted))
    throw new Error(`webmcp: tool "${toolName}" has ${part} JSON Schema cannot express: ${converted.problem}`);
  return converted;
};

/**
 * @param {unknown} input
 * @param {string} toolName
 * @param {string} part
 * @returns {Record<string, unknown>}
 */
const schemaOf = (input, toolName, part) => {
  if (isObject(input) && !isDescriptor(input)) {
    const keys = Object.keys(input);
    const values = Object.values(input);
    const fieldsRecord = values.some(isDescriptor) || (values.length > 0 && !keys.some((key) => JSON_SCHEMA_KEYWORDS.has(key)));
    if (!fieldsRecord) {
      const converted = fromJsonSchema(input);
      if (isProblem(converted))
        throw new Error(`webmcp: tool "${toolName}" has ${part} schema that cannot be checked: ${converted.problem}`);
      return schemaOrThrow(converted.type, toolName, part);
    }
  }
  return schemaOrThrow(input, toolName, part);
};

/**
 * @param {ToolAnnotations | undefined} annotations
 * @returns {Record<string, boolean> | undefined}
 */
const hintsOf = (annotations) => {
  if (annotations === undefined) return undefined;
  /** @type {Record<string, boolean>} */
  const hints = {};
  if (annotations.readOnly !== undefined) hints.readOnlyHint = annotations.readOnly;
  if (annotations.consequential !== undefined) hints.consequentialHint = annotations.consequential;
  if (annotations.untrustedContent !== undefined) hints.untrustedContentHint = annotations.untrustedContent;
  return Object.keys(hints).length > 0 ? hints : undefined;
};

/**
 * @param {Tool} tool
 * @returns {{ v1: Record<string, unknown>, v2: Record<string, unknown> }}
 */
const prepare = (tool) => {
  if (typeof tool.name !== "string" || !NAME.test(tool.name))
    throw new Error(`webmcp: tool name "${String(tool.name)}" must be 1-128 characters of A-Z a-z 0-9 _ - .`);
  if (typeof tool.description !== "string" || tool.description === "")
    throw new Error(`webmcp: tool "${tool.name}" needs a description`);

  const inputSchema = schemaOf(tool.input, tool.name, "an input");
  const outputSchema = tool.output === undefined ? undefined : schemaOf(tool.output, tool.name, "an output");
  const hints = hintsOf(tool.annotations);

  /** @param {unknown} input @param {ToolExecuteOptions | undefined} [options] */
  const execute = async (input, options) => {
    const checked = checkJson(inputSchema, input);
    if (!checked.ok)
      throw new Error(`webmcp: tool "${tool.name}" got invalid input: ${checked.problem}`);
    return await tool.execute(input, { signal: options?.signal ?? new AbortController().signal });
  };

  /** @type {Record<string, unknown>} */
  const v1 = { name: tool.name, description: tool.description, inputSchema, execute };
  if (tool.title !== undefined) v1.title = tool.title;
  if (outputSchema !== undefined) v1.outputSchema = outputSchema;
  if (hints !== undefined) v1.annotations = hints;

  /** @type {Record<string, unknown>} */
  const naturalLanguageProperties = { description: tool.description, inputSchema, outputSchema: outputSchema ?? {} };
  if (tool.title !== undefined) naturalLanguageProperties.title = tool.title;
  if (hints !== undefined) naturalLanguageProperties.annotations = hints;

  return { v1, v2: { name: tool.name, naturalLanguageProperties, execute } };
};

/**
 * Register a page's tools. Answers a function that unregisters all of them, by
 * aborting one controller per registration (WebMCP has no `unregisterTool`).
 * Where WebMCP is absent it does nothing and answers a no-op, so an app runs
 * the same everywhere.
 *
 * @param {Tool[]} tools
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {() => void}
 */
export const registerTools = (tools, options = {}) => {
  const api = chooseApi();
  if (api === null) return () => {};

  const prepared = tools.map((tool) => prepare(tool));
  const controllers = prepared.map(() => new AbortController());
  const unregister = () => {
    for (const controller of controllers) controller.abort();
  };

  if (options.signal?.aborted) unregister();
  else options.signal?.addEventListener("abort", unregister, { once: true });

  for (let index = 0; index < prepared.length; index += 1) {
    const controller = controllers[index];
    const tool = api.kind === "v2" ? prepared[index].v2 : prepared[index].v1;
    if (!controller.signal.aborted) api.registerTool(tool, { signal: controller.signal });
  }

  return unregister;
};
