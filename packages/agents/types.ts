/**
 * @file What the package's pieces share: a tool a program offers, its answer, the function that
 * answers a call, the events an agent session streams, and the session itself.
 */

/** A tool a program offers an agent: its name, what it does, and its input's JSON schema. */
export type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

/** What a tool answers: text for the agent, and whether it failed. */
export type ToolResult = {
  text: string;
  isError?: boolean;
};

/**
 * The program's answer to a tool call. `signal` is aborted when the agent cancels the call or goes
 * away, so work started for the call can stop.
 */
export type CallTool = (name: string, input: unknown, signal: AbortSignal) => Promise<ToolResult>;

/** One event of an agent's turn. A turn always ends with `done`, or with `error` when it could not. */
export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool-result"; id: string; text: string; isError: boolean }
  | { type: "done"; stop: string }
  | { type: "error"; message: string };

/** One agent process, kept alive across turns. */
export interface AgentSession {
  /** Run one turn and stream its events; the iterable ends after its `done` (or `error`). */
  prompt(text: string): AsyncIterable<AgentEvent>;
  /**
   * Replace the tools the session offers. The MCP server answers `tools/list` with them from then
   * on and sends `notifications/tools/list_changed`, so the agent sees the new list even mid-turn.
   * A call to a tool no longer listed answers an error naming it. Before the first prompt, this
   * just changes what the server starts with.
   */
  updateTools(tools: Tool[]): Promise<void>;
  /** Interrupt the turn running now, if one is. */
  cancel(): void;
  /** End the agent process and the MCP server, and remove the session's empty folder. */
  close(): Promise<void>;
}
