/**
 * @file The types of `@lightstart/webmcp`: the tools a page registers and the
 * adapter that maps them onto WebMCP.
 */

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

/** Whether this page can register async tools. */
export declare const webmcpAvailable: () => boolean;

/** Register a page's tools and answer a function that unregisters all of them. */
export declare const registerTools: (tools: Tool[], options?: { signal?: AbortSignal }) => () => void;
