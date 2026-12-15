# `@lightstart/agents`

Drive coding agents on a person's own subscription and give each session only a program's own
tools. Claude Code runs as `claude -p` over stream-json; opencode runs over ACP (`opencode acp`).
The program's tools are served to the agent by a local MCP server, and every tool call the agent
makes is answered by the program.

The package has no app knowledge: it starts a process, streams its events, and relays tool calls.
A phone OS, a desktop shell, or a test can host it.

## API

```ts
import { createMcpServer, startClaude, startAcp } from "@lightstart/agents";

type Tool = { name: string; description: string; inputSchema: Record<string, unknown> };
type ToolResult = { text: string; isError?: boolean };
type CallTool = (name: string, input: unknown, signal: AbortSignal) => Promise<ToolResult>;

const mcp = await createMcpServer({ name: "phone", tools, callTool });
// mcp.url, mcp.headers, mcp.configFor(name?), mcp.close()

const claude = startClaude({ cwd, model, tools, callTool, systemPrompt, executable });
const acp = startAcp({ command: ["opencode", "acp"], cwd, model, tools, callTool, systemPrompt });
```

`startClaude` and `startAcp` answer an `AgentSession` at once; the process and the MCP server start
on the first `prompt`. That keeps the signature synchronous while `createMcpServer` is async.

```ts
interface AgentSession {
  prompt(text: string): AsyncIterable<AgentEvent>; // one turn; ends with "done" (or "error")
  updateTools(tools: Tool[]): Promise<void>;       // replace the tools, announced to the agent
  cancel(): void;                                  // interrupts the current turn
  close(): Promise<void>;                          // ends the process and the MCP server
}

type AgentEvent =
  | { type: "text"; text: string }                              // streamed text deltas
  | { type: "tool"; id: string; name: string; input: unknown }  // a tool call the agent made
  | { type: "tool-result"; id: string; text: string; isError: boolean }
  | { type: "done"; stop: string }
  | { type: "error"; message: string };
```

A session is one process kept alive across turns: Claude Code with `--input-format stream-json`,
opencode as one ACP session on one process. Call `prompt` again after the previous turn's iterable
ends.

`createMcpServer` listens on `127.0.0.1` at a port the system picks, under a random token. It
answers `initialize`, `ping`, `tools/list` and `tools/call`, and declares the `tools.listChanged`
capability. A call is a server-sent event stream: the result when the program's `callTool` answers,
and a progress notification every ten seconds meanwhile so the agent's client keeps waiting.
`notifications/cancelled`, or the agent going away, aborts the `AbortSignal` the call was given.

A GET to the endpoint opens the server-to-client event stream, which stays open beside the POSTs.
`mcp.updateTools(tools)` replaces the list, so the next `tools/list` answers it, and sends
`notifications/tools/list_changed` on that stream: a page can register or drop a tool while a
conversation runs, and the agent learns of it mid-turn. A tool that is no longer listed answers a
tool error naming it when called. `AgentSession.updateTools` is the same on a running session,
before or after its first prompt.

`configFor(name)` returns the `mcpServers` configuration as JSON text (the shape Claude Code's
`--mcp-config` takes); pass it on, or point an agent at `url` and `headers` directly.

## How the agent is kept to the program's tools

### Claude Code

The session runs in an empty temporary folder, with these flags (checked against `claude --help`
on Claude Code 2.x):

| Flag | Why |
|---|---|
| `--tools ""` | no built-in tool at all (Read, Bash, Edit, WebFetch, …) |
| `--strict-mcp-config --mcp-config '<json>'` | only the program's MCP server, no other MCP config |
| `--setting-sources ""` | no user, project or local settings |
| `--disable-slash-commands` | no skills |
| `--allowedTools mcp__<server>` | the program's tools run without a prompt |
| `--permission-mode manual --permission-prompt-tool stdio` | every remaining permission prompt comes back over stdio |
| `--no-session-persistence` | nothing is written to the person's session history |
| `--append-system-prompt …` | the caller's system prompt, when given |

Every `can_use_tool` control request is answered by the package: a `mcp__<server>__*` tool is
allowed, anything else is denied. `CLAUDECODE` and `CLAUDE_CODE_ENTRYPOINT` are removed from the
child's environment.

Claude Code's subscription login means **not** `--bare`: bare mode accepts only an API key. The
person signs in with the CLI as usual; the package never reads or writes a key.

### opencode

The session is one `opencode acp` process. `OPENCODE_CONFIG_CONTENT` turns off every built-in
tool (`bash`, `read`, `edit`, `write`, `glob`, `grep`, `list`, `webfetch`, `websearch`, `task`,
`todowrite`, `todoread`, `patch`, `skill`, `invalid`) and sets its permission to `deny`. The
program's server is passed in `session/new`'s `mcpServers`, so its tools are named
`<server>_<tool>`. Every `session/request_permission` is answered by the package: an
`allow_once`/`allow_always` option for a `<server>_*` call, a `reject_once`/`reject_always` option
for anything else.

The package also removes `CLAUDECODE` and `CLAUDE_CODE_ENTRYPOINT` from opencode's environment. The
person's own opencode login is used; no key is passed.

If a future opencode adds a built-in tool and does not name it in its config, the permission step
still refuses it (it is not `<server>_*`), and the README's list is the one to extend.

### Both

- The agent's only tools are the ones the program serves. The working folder is empty, so even a
  tool that reads files finds nothing.
- `cwd` is accepted for the caller's bookkeeping but the process runs in an empty temporary
  folder; the folder is removed on `close`.
- `systemPrompt` is appended to Claude Code's prompt. ACP has no system-prompt parameter, so it is
  prepended to the first prompt.
- `model` is passed to Claude Code with `--model` and set on the ACP session through
  `session/set_config_option` (category `model`).

## Tests

`node --test` from this package runs the unit tests: the MCP server over real HTTP (its token, a
call, an error, a cancellation), the ACP client replaying lightcode's recorded opencode exchange
(`test/fixtures/acp-opencode.ndjson`, played by `test/fixtures/fake-acp.mjs`), and the Claude client
against `test/fixtures/fake-claude.mjs`, which speaks stream-json and records the flags it was
started with.

The live test uses the person's own subscription and is skipped unless `LIGHT_LIVE=1`:

```bash
LIGHT_LIVE=1 node --test test/live.test.ts
```

For each of claude and opencode it starts a session with one `add(a, b)` tool, asks the agent to
use it for 2 and 3, checks the call arrived over MCP with `{a: 2, b: 3}` and the reply contains
`5`, then asks it to run `echo hi` and checks no tool other than `add` was called.

opencode's free default model (`opencode/big-pickle`) accepted the prompt and never answered in a
run of 2026-12-10, so the live test names a model: `opencode-go/deepseek-v4.1-flash`, or
`LIGHT_LIVE_OPENCODE_MODEL`. A caller should name its model too, and cancel a turn that stays silent.
On 2026-12-10 the live test passed for both: Claude Code in 4.5 s and opencode in 8.5 s for the two
prompts.

## License

GNU Affero General Public License, version 3 or any later version (AGPL-3.0-or-later), see LICENSE; until 2026-12-15 it was MIT, and what was released under MIT stays so.
