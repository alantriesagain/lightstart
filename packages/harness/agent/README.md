# src/agent

`mcp.ts` is `McpServer`, an app's own tools served to the agents the user runs over MCP (streamable HTTP on 127.0.0.1, a token per agent plugin, the config file an agent is started with); the app names it. `answer` caps a `tools/call` result at `resultLimit` (40,000 characters by default) with `capResult`: a longer answer keeps its first 30,000 and last 8,000 characters around a paragraph saying how much was cut, and the cut is written to the run's log with the tool's name and both sizes.

`completer.ts` is `Completer`, one short completion from a model, and `Completion`, its text or why there is none; the app subclasses it over the light agent's model providers. `titles.ts` (`Titler`) and `summaries.ts` (`Summarizer`) ask a `Completer` for a session's title and for summaries of a turn or a session, over prompts of their own; with no completer they queue nothing and note that a model provider with a key is needed. Their answers are cleaned and handed to the app's callbacks.

`executable.ts` is `claudeExecutable`: the Claude Code CLI lightcode finds as the claude plugin finds the agent's own on the plugin API. The conversation with Claude Code is the claude plugin's (`plugins/claude`), over the plugin API.
