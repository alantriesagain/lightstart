/**
 * @file @lightstart/webmcp
 * One adapter over WebMCP: a page registers tools an agent can call without
 * touching `document.modelContext` or `window.toolManager` itself. Inputs are
 * declared as `T` fields (or JSON Schema), and every call is checked before
 * `execute` runs, since Chromium checks nothing and any agent may call.
 */

import { checkJson, fromJsonSchema, toJsonSchema } from "@lightstart/light/types/json-schema";

/** Hints an agent reads about a tool. */
export interface ToolAnnotations {
  /** May run without asking the person. */
  readOnly?: boolean;
  /** Always asks the person first. */
  consequential?: boolean;
  /** The output may carry injected text. */
  untrustedContent?: boolean;
}

/** The options a tool's `execute` receives. */
export interface ToolExecuteOptions {
  /** Aborted when the call or the registration is over. */
  signal: AbortSignal;
}

/** A tool a page offers. */
export interface Tool {
  /** 1-128 characters of `A-Z a-z 0-9 _ - .`. */
  name: string;
  /** A person-facing name. */
  title?: string;
  /** The model-facing description of the tool. */
  description: string;
  /** A `T` fields record, a `T` descriptor, or a JSON Schema object. */
  input: unknown;
  /** The same forms, for the value `execute` answers. */
  output?: unknown;
  /** Hints the agent reads. */
  annotations?: ToolAnnotations;
  execute(input: unknown, options: ToolExecuteOptions): unknown | Promise<unknown>;
}

interface ToolApi {
  registerTool(tool: unknown, options: { signal: AbortSignal }): unknown;
}

interface ChosenApi {
  kind: "v1" | "v2";
  registerTool(tool: unknown, options: { signal: AbortSignal }): unknown;
}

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

const globals = globalThis as unknown as Record<string, unknown>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isDescriptor = (value: unknown): value is { $type: string } => isObject(value) && typeof value.$type === "string";

const isToolApi = (value: unknown): value is ToolApi => isObject(value) && typeof value.registerTool === "function";

const isProblem = (value: unknown): value is { problem: string } =>
  isObject(value) && typeof value.problem === "string" && Object.keys(value).length === 1;

const modelContextApi = (): ToolApi | null => {
  const document = globals.document;
  if (!isObject(document)) return null;
  const context = document.modelContext;
  return isToolApi(context) ? context : null;
};

const toolManagerApi = (): ToolApi | null => {
  const window = globals.window;
  if (!isObject(window)) return null;
  const manager = window.toolManager;
  return isToolApi(manager) ? manager : null;
};

// The WebMCP API this page offers: `window.toolManager` when it exists (the
// redesign), else `document.modelContext`, else `null`.
const chooseApi = (): ChosenApi | null => {
  const manager = toolManagerApi();
  if (manager !== null)
    return { kind: "v2", registerTool: (tool, options) => manager.registerTool(tool, options) };
  const context = modelContextApi();
  if (context !== null)
    return { kind: "v1", registerTool: (tool, options) => context.registerTool(tool, options) };
  return null;
};

/** Whether this page can register async tools. */
export const webmcpAvailable = (): boolean => toolManagerApi() !== null || modelContextApi() !== null;

const schemaOrThrow = (schema: unknown, toolName: string, part: string): Record<string, unknown> => {
  const converted = toJsonSchema(schema);
  if (isProblem(converted))
    throw new Error(`webmcp: tool "${toolName}" has ${part} JSON Schema cannot express: ${converted.problem}`);
  return converted;
};

const schemaOf = (input: unknown, toolName: string, part: string): Record<string, unknown> => {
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

const hintsOf = (annotations: ToolAnnotations | undefined): Record<string, boolean> | undefined => {
  if (annotations === undefined) return undefined;
  const hints: Record<string, boolean> = {};
  if (annotations.readOnly !== undefined) hints.readOnlyHint = annotations.readOnly;
  if (annotations.consequential !== undefined) hints.consequentialHint = annotations.consequential;
  if (annotations.untrustedContent !== undefined) hints.untrustedContentHint = annotations.untrustedContent;
  return Object.keys(hints).length > 0 ? hints : undefined;
};

const prepare = (tool: Tool): { v1: Record<string, unknown>; v2: Record<string, unknown> } => {
  if (typeof tool.name !== "string" || !NAME.test(tool.name))
    throw new Error(`webmcp: tool name "${String(tool.name)}" must be 1-128 characters of A-Z a-z 0-9 _ - .`);
  if (typeof tool.description !== "string" || tool.description === "")
    throw new Error(`webmcp: tool "${tool.name}" needs a description`);

  const inputSchema = schemaOf(tool.input, tool.name, "an input");
  const outputSchema = tool.output === undefined ? undefined : schemaOf(tool.output, tool.name, "an output");
  const hints = hintsOf(tool.annotations);

  const execute = async (input: unknown, options?: ToolExecuteOptions): Promise<unknown> => {
    const checked = checkJson(inputSchema, input);
    if (!checked.ok)
      throw new Error(`webmcp: tool "${tool.name}" got invalid input: ${checked.problem}`);
    return await tool.execute(input, { signal: options?.signal ?? new AbortController().signal });
  };

  const v1: Record<string, unknown> = { name: tool.name, description: tool.description, inputSchema, execute };
  if (tool.title !== undefined) v1.title = tool.title;
  if (outputSchema !== undefined) v1.outputSchema = outputSchema;
  if (hints !== undefined) v1.annotations = hints;

  const naturalLanguageProperties: Record<string, unknown> = { description: tool.description, inputSchema, outputSchema: outputSchema ?? {} };
  if (tool.title !== undefined) naturalLanguageProperties.title = tool.title;
  if (hints !== undefined) naturalLanguageProperties.annotations = hints;

  return { v1, v2: { name: tool.name, naturalLanguageProperties, execute } };
};

/**
 * Register a page's tools. Answers a function that unregisters all of them, by
 * aborting one controller per registration (WebMCP has no `unregisterTool`).
 * Where WebMCP is absent it does nothing and answers a no-op, so an app runs
 * the same everywhere.
 */
export const registerTools = (tools: Tool[], options: { signal?: AbortSignal } = {}): (() => void) => {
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
