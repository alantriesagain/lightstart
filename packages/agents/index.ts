/**
 * @file Drive coding agents on a person's own subscription and give each session only a program's
 * own tools, served over a local MCP server. `startClaude` runs `claude -p` over stream-json;
 * `startAcp` runs an ACP agent such as `opencode acp`; `createMcpServer` is the server both point
 * their agent at.
 */
export { createMcpServer } from "./mcp.ts";
export type { McpServer } from "./mcp.ts";
export { startClaude } from "./claude.ts";
export type { ClaudeOptions } from "./claude.ts";
export { startAcp } from "./acp.ts";
export type { AcpOptions } from "./acp.ts";
export type { AgentEvent, AgentSession, CallTool, Tool, ToolResult } from "./types.ts";
